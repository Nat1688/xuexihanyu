/** M4 — Learn is disabled unless LEARN_ENABLED=true (production default: absent). */
import { ConfigError, loadServerConfig } from '../../src/config/config.loader';
import { StudentSessionNotFoundError } from '../../src/modules/student/domain';
import { type StudySessionService } from '../../src/modules/study/application/study-session.service';
import { StudyController, learnEnabled } from '../../src/modules/study/http/study.controller';
import { SYNTHETIC_SERVER_CONFIG } from '../support/factories';

const env = (extra: Record<string, string>) => ({ ...SYNTHETIC_SERVER_CONFIG, ...extra });

describe('M4 Learn feature gate', () => {
  it('is off when the variable is absent or "false", on only for "true"', () => {
    expect(learnEnabled(loadServerConfig(env({})))).toBe(false);
    expect(learnEnabled(loadServerConfig(env({ LEARN_ENABLED: 'false' })))).toBe(false);
    expect(learnEnabled(loadServerConfig(env({ LEARN_ENABLED: 'true' })))).toBe(true);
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
    const controller = new StudyController(study, loadServerConfig(env({})));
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
