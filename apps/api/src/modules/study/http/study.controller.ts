/**
 * M4 — Learn study-session HTTP surface (STUDENT only, CSRF on mutations).
 *
 * Disabled unless `LEARN_ENABLED=true` AND `EVIDENCE_SCHEMA_VERSION=2`: every
 * route otherwise answers with the same
 * safe 404 as an unknown session, so production stays unaffected until
 * staging/operational acceptance enables it.
 */
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Optional,
  Param,
  Post,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { SERVER_CONFIG } from '../../../config/config.module';
import { type ServerConfig } from '../../../config/config.schema';
import { CsrfInvalidError } from '../../identity/application/auth-errors';
import { CSRF_COOKIE_NAME } from '../../identity/application/cookie-policy';
import { CSRF_HEADER, verifyCsrfProof } from '../../identity/domain/csrf';
import { AuthGuard, readCookie } from '../../identity/http/auth.guard';
import { type AuthenticatedRequest } from '../../identity/http/authenticated-request';
import { RequireRoles } from '../../identity/http/require-roles';
import { RoleGuard } from '../../identity/http/role.guard';
import { StudentSessionNotFoundError } from '../../student/domain';
import { StudentExceptionFilter } from '../../student/http/student-exception.filter';
import {
  StudySessionService,
  type StudyActor,
  type StudyQuestionView,
  type StudySessionView,
} from '../application/study-session.service';
import { LessonProgressService } from '../application/lesson-progress.service';

const PUBLIC_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * M4: Learn is OFF unless explicitly enabled, and only together with evidence v2.
 * Without v2 every Learn answer would be LEGACY evidence, which mastery rule v2
 * credits per submission and would therefore inflate mastery.
 */
export function learnEnabled(config?: Readonly<ServerConfig> | null): boolean {
  return config?.LEARN_ENABLED === 'true' && config?.EVIDENCE_SCHEMA_VERSION === '2';
}

export function actorOf(req: AuthenticatedRequest): StudyActor {
  const principal = req.auth!.principal;
  return { publicId: principal.publicId, roles: principal.roles };
}

export function assertCsrf(req: AuthenticatedRequest): void {
  const auth = req.auth;
  if (!auth) throw new CsrfInvalidError();
  const headerToken = req.headers[CSRF_HEADER];
  const ok = verifyCsrfProof({
    cookieToken: readCookie(req.headers.cookie, CSRF_COOKIE_NAME),
    headerToken: Array.isArray(headerToken) ? headerToken[0] : headerToken,
    sessionHash: auth.csrfHash,
  });
  if (!ok) throw new CsrfInvalidError();
}

export function requireId(value: unknown): string {
  if (typeof value !== 'string' || !PUBLIC_ID.test(value)) throw new StudentSessionNotFoundError();
  return value;
}

function projectSession(view: StudySessionView): Record<string, unknown> {
  return {
    sessionId: view.sessionPublicId,
    lessonId: view.lessonPublicId,
    kind: view.kind,
    status: view.status,
    endReason: view.endReason,
    expiresAt: view.expiresAt.toISOString(),
    progress: view.progress,
    assignmentId: view.assignmentPublicId,
  };
}

function projectQuestion(view: StudyQuestionView): Record<string, unknown> {
  return {
    sessionId: view.sessionPublicId,
    questionId: view.questionPublicId,
    position: view.position,
    mode: view.mode,
    format: view.format,
    prompt: view.prompt,
    options: view.options,
    expiresAt: view.expiresAt.toISOString(),
  };
}

@Controller('student/study')
@UseGuards(AuthGuard, RoleGuard)
@RequireRoles('STUDENT')
@UseFilters(StudentExceptionFilter)
export class StudyController {
  constructor(
    private readonly study: StudySessionService,
    @Optional() @Inject(SERVER_CONFIG) private readonly config?: Readonly<ServerConfig>,
    @Optional() private readonly progressService?: LessonProgressService,
  ) {}

  private gate(): void {
    if (!learnEnabled(this.config)) throw new StudentSessionNotFoundError();
  }

  @Post('learn')
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  async start(
    @Req() req: AuthenticatedRequest,
    @Body() body: { lessonId?: unknown; assignmentId?: unknown },
  ) {
    this.gate();
    assertCsrf(req);
    const assignmentId =
      body?.assignmentId === undefined || body?.assignmentId === null
        ? null
        : requireId(body.assignmentId);
    const view = await this.study.startLearn(
      actorOf(req),
      requireId(body?.lessonId),
      new Date(),
      assignmentId,
    );
    return projectSession(view);
  }

  /** M8: own progress for one lesson. Not feature-gated: it reads existing evidence only. */
  @Get('lessons/:lessonId/progress')
  @Header('Cache-Control', 'no-store')
  async progress(@Req() req: AuthenticatedRequest, @Param('lessonId') lessonId: string) {
    if (!this.progressService) throw new StudentSessionNotFoundError();
    const view = await this.progressService.forLesson(actorOf(req), requireId(lessonId));
    return {
      lessonId: view.lessonPublicId,
      summary: view.summary,
      learnCompleted: view.learnCompleted,
      items: view.items.map((i) => ({
        itemId: i.itemPublicId,
        simplified: i.simplified,
        pinyin: i.pinyin,
        meaning: i.meaning,
        state: i.state,
        dueAt: i.dueAt ? i.dueAt.toISOString() : null,
      })),
      tests: view.tests.map((t) => ({
        sessionId: t.sessionPublicId,
        correct: t.correct,
        total: t.total,
        percent: t.percent,
        finalizedAt: t.finalizedAt.toISOString(),
      })),
    };
  }

  @Get('sessions/:sessionId')
  @Header('Cache-Control', 'no-store')
  async session(@Req() req: AuthenticatedRequest, @Param('sessionId') id: string) {
    this.gate();
    return projectSession(await this.study.getSession(actorOf(req), requireId(id), new Date()));
  }

  @Post('sessions/:sessionId/next')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async next(@Req() req: AuthenticatedRequest, @Param('sessionId') id: string) {
    this.gate();
    assertCsrf(req);
    const view = await this.study.next(actorOf(req), requireId(id), new Date());
    return view.done
      ? { done: true, session: projectSession(view.session) }
      : {
          done: false,
          question: projectQuestion(view.question),
          session: projectSession(view.session),
        };
  }

  @Post('sessions/:sessionId/questions/:questionId/answers')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async answer(
    @Req() req: AuthenticatedRequest,
    @Param('sessionId') id: string,
    @Param('questionId') questionId: string,
    @Body() body: { submissionToken?: unknown; answer?: unknown },
  ) {
    this.gate();
    assertCsrf(req);
    const view = await this.study.answer(
      actorOf(req),
      requireId(id),
      requireId(questionId),
      body?.submissionToken,
      body?.answer,
      new Date(),
    );
    return {
      correct: view.correct,
      feedback: view.feedback,
      expected: view.expected,
      received: view.received,
      integrityStatus: view.integrityStatus,
      session: projectSession(view.session),
    };
  }
}
