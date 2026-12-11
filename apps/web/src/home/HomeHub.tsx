/**
 * HANNGU-01: public home with three sections. HUB-ONLY-01 (Owner 2026-12-11): it is
 * also the only signed-in page; admins additionally reach dictionary management.
 * Presentation and navigation only; every protected call stays server-authorised.
 */
import type { DictionaryMode } from '../dictionary/Dictionary';
import { WorkspaceBrand } from '../WorkspaceBrand';
import './home-hub.css';

export const HAN_NGU_URL = '/han-ngu/';

export interface HomeHubProps {
  signedIn: boolean;
  /** Shows "Quản lý từ điển"; the server still authorises every admin call. */
  isAdmin?: boolean;
  logoutBusy?: boolean;
  logoutError?: string | null;
  onTools: () => void;
  onDictionary: (mode?: DictionaryMode) => void;
  onLogin: () => void;
  onLogout?: () => void;
}

export function HomeHub({
  signedIn,
  isAdmin = false,
  logoutBusy = false,
  logoutError = null,
  onTools,
  onDictionary,
  onLogin,
  onLogout,
}: HomeHubProps) {
  return (
    <section className="home-hub" aria-labelledby="home-hub-title">
      <div className="home-hub-bar">
        <WorkspaceBrand />
        {signedIn ? (
          <button
            type="button"
            className="clp-button clp-button--secondary"
            disabled={logoutBusy}
            onClick={onLogout}
          >
            Đăng xuất
          </button>
        ) : (
          <button type="button" className="clp-button clp-button--secondary" onClick={onLogin}>
            Đăng nhập
          </button>
        )}
      </div>
      {logoutError ? (
        <p role="alert" className="home-hub-alert">
          {logoutError}
        </p>
      ) : null}
      <div className="home-hub-hero">
        <h1 id="home-hub-title" className="cultural-title">
          HỌC TIẾNG TRUNG
          <span lang="zh-Hans">学习汉语</span>
        </h1>
        <p className="cultural-intro">
          Học theo sáu quyển Hán ngữ, luyện phát âm và tra từ ở cùng một nơi.
        </p>
      </div>
      <div className="home-hub-grid">
        <article className="clp-card home-hub-card">
          <span className="home-hub-symbol" lang="zh-Hans" aria-hidden="true">
            课
          </span>
          <h2>Giáo trình Hán ngữ</h2>
          <p>76 bài, 760 từ vựng từ quyển 1 đến quyển 6. Lật thẻ, học, kiểm tra và ghép thẻ.</p>
          <a className="clp-button home-hub-action" href={HAN_NGU_URL}>
            Vào học
          </a>
        </article>
        <article className="clp-card home-hub-card">
          <span className="home-hub-symbol" lang="zh-Hans" aria-hidden="true">
            拼
          </span>
          <h2>Công cụ học tập</h2>
          <p>Pinyin Studio luyện phát âm và công cụ tạo giấy tập viết chữ Hán để in.</p>
          <button
            type="button"
            className="clp-button home-hub-action"
            data-learning-tools-trigger
            onClick={onTools}
          >
            Mở công cụ
          </button>
        </article>
        <article className="clp-card home-hub-card">
          <span className="home-hub-symbol" lang="zh-Hans" aria-hidden="true">
            典
          </span>
          <h2>Từ điển</h2>
          <p>Tra theo chữ Hán, Pinyin, tiếng Việt hoặc tiếng Anh, kèm tiếng Trung chuyên ngành.</p>
          <button
            type="button"
            className="clp-button home-hub-action"
            data-dictionary-trigger
            onClick={() => onDictionary('reference')}
          >
            {signedIn ? 'Tra từ' : 'Đăng nhập để tra từ'}
          </button>
          {signedIn ? (
            <span className="home-hub-more">
              <button
                type="button"
                className="clp-button clp-button--secondary"
                onClick={() => onDictionary('specialties')}
              >
                Tiếng Trung chuyên ngành
              </button>
              {isAdmin ? (
                <button
                  type="button"
                  className="clp-button clp-button--secondary"
                  onClick={() => onDictionary('admin')}
                >
                  Quản lý từ điển
                </button>
              ) : null}
            </span>
          ) : null}
        </article>
      </div>
      <div className="cultural-landmarks" aria-hidden="true" />
    </section>
  );
}
