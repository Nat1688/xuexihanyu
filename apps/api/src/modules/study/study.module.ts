/**
 * M4 — Study module: thin orchestration for multi-question study sessions.
 *
 * Composes existing modules only (no new engine): Student (content reader +
 * question/submission repository), Exercise (generate/evaluate), Learning
 * events + Mastery (through the shared SubmissionPipeline).
 */
import { Module } from '@nestjs/common';
import { SERVER_CONFIG } from '../../config/config.module';
import { type ServerConfig } from '../../config/config.schema';
import { ExerciseService } from '../exercise/application/exercise-service';
import { ExerciseModule } from '../exercise/exercise.module';
import { StructuredLogger } from '../foundation/logging/structured-logger';
import { PrismaModule } from '../foundation/prisma.module';
import { IdentityModule } from '../identity/identity.module';
import { LearningEventService } from '../learning-events/application/learning-event-service';
import { LearningEventsModule } from '../learning-events/learning-events.module';
import { MasteryService } from '../mastery/application/mastery-service';
import { MasteryModule } from '../mastery/mastery.module';
import {
  type AnswerSessionRepository,
  type StudentContentReader,
} from '../student/application/student-ports';
import { SubmissionPipeline } from '../student/application/submission-pipeline';
import { StudentModule, evidenceSchemaVersionFrom } from '../student/student.module';
import { STUDENT_CONTENT_READER, STUDENT_SESSION_REPOSITORY } from '../student/student.tokens';
import { StudySessionService } from './application/study-session.service';
import { LessonProgressService } from './application/lesson-progress.service';
import { TestSessionService } from './application/test-session.service';
import { StudyController } from './http/study.controller';
import { TestController } from './http/test.controller';
import { PrismaStudySessionRepository } from './infrastructure/prisma-study-session.repository';
import { PrismaTestSessionRepository } from './infrastructure/prisma-test-session.repository';

@Module({
  imports: [
    PrismaModule,
    IdentityModule,
    StudentModule,
    ExerciseModule,
    LearningEventsModule,
    MasteryModule,
  ],
  controllers: [StudyController, TestController],
  providers: [
    PrismaStudySessionRepository,
    PrismaTestSessionRepository,
    {
      // M8: the student's own lesson progress.
      provide: LessonProgressService,
      inject: [STUDENT_CONTENT_READER, PrismaStudySessionRepository],
      useFactory: (content: StudentContentReader, studies: PrismaStudySessionRepository) =>
        new LessonProgressService({ content, studies }),
    },
    {
      // M7: configurable Test over the same content, question and evidence pipeline.
      provide: TestSessionService,
      inject: [
        PrismaTestSessionRepository,
        PrismaStudySessionRepository,
        STUDENT_CONTENT_READER,
        STUDENT_SESSION_REPOSITORY,
        ExerciseService,
        LearningEventService,
        MasteryService,
        { token: SERVER_CONFIG, optional: true },
        { token: StructuredLogger, optional: true },
      ],
      useFactory: (
        tests: PrismaTestSessionRepository,
        studies: PrismaStudySessionRepository,
        content: StudentContentReader,
        answers: AnswerSessionRepository,
        exercises: ExerciseService,
        events: LearningEventService,
        mastery: MasteryService,
        config?: Readonly<ServerConfig>,
        logger?: StructuredLogger,
      ) => {
        // The app-wide logger (FoundationLoggingModule); a default one when absent.
        const testLogger = (logger ?? new StructuredLogger()).child('TestSession');
        return new TestSessionService({
          tests,
          studies,
          content,
          exercises,
          answers,
          pipeline: new SubmissionPipeline({
            sessions: answers,
            events,
            mastery,
            evidenceSchemaVersion: evidenceSchemaVersionFrom(config),
          }),
          onStuckTestFailure: (testPublicId, errorName) =>
            testLogger.event('warn', 'test.stuck_practice_finalize_failed', {
              testPublicId,
              error: errorName,
            }),
        });
      },
    },
    {
      provide: StudySessionService,
      inject: [
        PrismaStudySessionRepository,
        STUDENT_CONTENT_READER,
        STUDENT_SESSION_REPOSITORY,
        ExerciseService,
        LearningEventService,
        MasteryService,
        { token: SERVER_CONFIG, optional: true },
      ],
      useFactory: (
        studies: PrismaStudySessionRepository,
        content: StudentContentReader,
        answers: AnswerSessionRepository,
        exercises: ExerciseService,
        events: LearningEventService,
        mastery: MasteryService,
        config?: Readonly<ServerConfig>,
      ) =>
        new StudySessionService({
          studies,
          content,
          exercises,
          answers,
          pipeline: new SubmissionPipeline({
            sessions: answers,
            events,
            mastery,
            evidenceSchemaVersion: evidenceSchemaVersionFrom(config),
          }),
        }),
    },
  ],
})
export class StudyModule {}
