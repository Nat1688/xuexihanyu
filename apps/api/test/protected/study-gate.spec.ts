/** M4 — Learn is disabled unless LEARN_ENABLED=true (production default: absent). */
import { ConfigError, loadServerConfig } from '../../src/config/config.loader';
import { StudentSessionNotFoundError } from '../../src/modules/student/domain';
import { type StudySessionService } from '../../src/modules/study/application/study-session.service';
import { StudyController, learnEnabled } from '../../src/modules/study/http/study.controller';
import { type TestSessionService } from '../../src/modules/study/application/test-session.service';
import { TestController, testEnabled } from '../../src/modules/study/http/test.controller';
import { SYNTHETIC_SERVER_CONFIG } from '../support/factories';

const env = (extra: Record<string, string>) => ({ ...SYNTHETIC_SERVER_CONFIG, ...extra });

describe('M4 Learn feature gate', () => {
  it('is on only for LEARN_ENABLED="true" together with evidence v2', () => {
    expect(learnEnabled(loadServerConfig(env({})))).toBe(false);
    expect(learnEnabled(loadServerConfig(env({ LEARN_ENABLED: 'false' })))).toBe(false);
    expect(learnEnabled(loadServerConfig(env({ LEARN_ENABLED: 'true' })))).toBe(false);
    expect(
      learnEnabled(loadServerConfig(env({ LEARN_ENABLED: 'false', EVIDENCE_SCHEMA_VERSION: '2' }))),
    ).toBe(false);
    expect(
      learnEnabled(loadServerConfig(env({ LEARN_ENABLED: 'true', EVIDENCE_SCHEMA_VERSION: '2' }))),
    ).toBe(true);
    expect(learnEnabled(undefined)).toBe(false);
    expect(() => loadServerConfig(env({ LEARN_ENABLED: 'yes' }))).toThrow(ConfigError);
  });

  it('every route answers 404 and never reaches the service while disabled', async () => {
    const study = new Proxy(
      {},
      {
        get: () => {
          throw new Error('service must not be called');
        },
      },
    ) as StudySessionService;
    const controller = new StudyController(study, loadServerConfig(env({ LEARN_ENABLED: 'true' })));
    const req = {} as never;
    await expect(controller.start(req, { lessonId: 'x' })).rejects.toBeInstanceOf(
      StudentSessionNotFoundError,
    );
    await expect(controller.session(req, 'x')).rejects.toBeInstanceOf(StudentSessionNotFoundError);
    await expect(controller.next(req, 'x')).rejects.toBeInstanceOf(StudentSessionNotFoundError);
    await expect(controller.answer(req, 'x', 'y', {})).rejects.toBeInstanceOf(
      StudentSessionNotFoundError,
    );
  });
});

describe('M7 Test feature gate', () => {
  it('requires TEST_ENABLED=true AND evidence v2', () => {
    expect(testEnabled(loadServerConfig(env({})))).toBe(false);
    expect(testEnabled(loadServerConfig(env({ TEST_ENABLED: 'true' })))).toBe(false);
    expect(
      testEnabled(loadServerConfig(env({ TEST_ENABLED: 'true', EVIDENCE_SCHEMA_VERSION: '2' }))),
    ).toBe(true);
    expect(testEnabled(undefined)).toBe(false);
    expect(() => loadServerConfig(env({ TEST_ENABLED: 'yes' }))).toThrow(ConfigError);
  });

  it('every Test route answers 404 and never reaches the service while disabled', async () => {
    const tests = new Proxy(
      {},
      {
        get: () => {
          throw new Error('service must not be called');
        },
      },
    ) as TestSessionService;
    const controller = new TestController(tests, loadServerConfig(env({ TEST_ENABLED: 'true' })));
    const req = {} as never;
    await expect(controller.start(req, { lessonId: 'x' })).rejects.toBeInstanceOf(
      StudentSessionNotFoundError,
    );
    await expect(controller.get(req, 'x')).rejects.toBeInstanceOf(StudentSessionNotFoundError);
    await expect(controller.draft(req, 'x', 'y', {})).rejects.toBeInstanceOf(
      StudentSessionNotFoundError,
    );
    await expect(controller.submit(req, 'x', {})).rejects.toBeInstanceOf(
      StudentSessionNotFoundError,
    );
  });
});
