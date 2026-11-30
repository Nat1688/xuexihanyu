/**
 * M7 — Test HTTP surface (`/student/study/tests`, STUDENT only, CSRF on mutations).
 *
 * Disabled unless `TEST_ENABLED=true`: every route then answers with the same
 * safe 404 as an unknown session. While a Test is not FINALIZED the payload
 * carries prompts, options and the learner's own drafts only — never a key,
 * an expected answer or a verdict.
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
import { AuthGuard } from '../../identity/http/auth.guard';
import { type AuthenticatedRequest } from '../../identity/http/authenticated-request';
import { RequireRoles } from '../../identity/http/require-roles';
import { RoleGuard } from '../../identity/http/role.guard';
import { StudentSessionNotFoundError } from '../../student/domain';
import { StudentExceptionFilter } from '../../student/http/student-exception.filter';
import { TestSessionService, type TestView } from '../application/test-session.service';
import { actorOf, assertCsrf, requireId } from './study.controller';

/**
 * M7: Test is OFF unless explicitly enabled, and only together with evidence v2
 * so every Test answer is recorded as ASSESSMENT evidence.
 */
export function testEnabled(config?: Readonly<ServerConfig> | null): boolean {
  return config?.TEST_ENABLED === 'true' && config?.EVIDENCE_SCHEMA_VERSION === '2';
}

function projectTest(view: TestView): Record<string, unknown> {
  return {
    sessionId: view.sessionPublicId,
    lessonId: view.lessonPublicId,
    assignmentId: view.assignmentPublicId,
    kind: 'TEST',
    status: view.status,
    expiresAt: view.expiresAt.toISOString(),
    config: view.config,
    questions: view.questions.map((q) => ({
      questionId: q.questionPublicId,
      position: q.position,
      mode: q.mode,
      format: q.format,
      prompt: q.prompt,
      options: q.options,
      draft: q.draft,
    })),
    result: view.result
      ? {
          score: view.result.score,
          questions: view.result.questions.map((q) => ({
            questionId: q.questionPublicId,
            position: q.position,
            prompt: q.prompt,
            format: q.format,
            submitted: q.submitted,
            expected: q.expected,
            correct: q.correct,
            feedback: q.feedback,
          })),
        }
      : null,
  };
}

@Controller('student/study/tests')
@UseGuards(AuthGuard, RoleGuard)
@RequireRoles('STUDENT')
@UseFilters(StudentExceptionFilter)
export class TestController {
  constructor(
    private readonly tests: TestSessionService,
    @Optional() @Inject(SERVER_CONFIG) private readonly config?: Readonly<ServerConfig>,
  ) {}

  private gate(): void {
    if (!testEnabled(this.config)) throw new StudentSessionNotFoundError();
  }

  @Post()
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  async start(
    @Req() req: AuthenticatedRequest,
    @Body() body: { lessonId?: unknown; assignmentId?: unknown; config?: unknown },
  ) {
    this.gate();
    assertCsrf(req);
    const assignmentId =
      body?.assignmentId === undefined || body?.assignmentId === null
        ? null
        : requireId(body.assignmentId);
    return projectTest(
      await this.tests.startTest(
        actorOf(req),
        requireId(body?.lessonId),
        new Date(),
        assignmentId,
        body?.config,
      ),
    );
  }

  @Get(':sessionId')
  @Header('Cache-Control', 'no-store')
  async get(@Req() req: AuthenticatedRequest, @Param('sessionId') id: string) {
    this.gate();
    return projectTest(await this.tests.getTest(actorOf(req), requireId(id), new Date()));
  }

  @Post(':sessionId/questions/:questionId/draft')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async draft(
    @Req() req: AuthenticatedRequest,
    @Param('sessionId') id: string,
    @Param('questionId') questionId: string,
    @Body() body: { answer?: unknown },
  ) {
    this.gate();
    assertCsrf(req);
    await this.tests.saveDraft(
      actorOf(req),
      requireId(id),
      requireId(questionId),
      body?.answer ?? null,
      new Date(),
    );
    return { saved: true };
  }

  @Post(':sessionId/submit')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async submit(
    @Req() req: AuthenticatedRequest,
    @Param('sessionId') id: string,
    @Body() body: { submissionToken?: unknown },
  ) {
    this.gate();
    assertCsrf(req);
    return projectTest(
      await this.tests.submit(actorOf(req), requireId(id), body?.submissionToken, new Date()),
    );
  }
}
