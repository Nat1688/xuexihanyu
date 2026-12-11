/**
 * HANNGU-01: temporary public home with three sections. Presentation and
 * navigation only; every protected call stays server-authorised.
 */
import { WorkspaceBrand } from '../WorkspaceBrand';
import './home-hub.css';

export const HAN_NGU_URL = '/han-ngu/';

export interface HomeHubProps {
  signedIn: boolean;
  workspaceLabel: string | null;
  onTools: () => void;
  onDictionary: () => void;
  onLogin: () => void;
  onWorkspace: () => void;
}

export function HomeHub({
  signedIn,
  workspaceLabel,
  onTools,
  onDictionary,
  onLogin,
  onWorkspace,
}: HomeHubProps) {
  return (
    <section className="home-hub" aria-labelledby="home-hub-title">
      <div className="home-hub-bar">
        <WorkspaceBrand />
        {signedIn ? (
          workspaceLabel ? (
            <button
              type="button"
              className="clp-button clp-button--secondary"
              onClick={onWorkspace}
            >
              {workspaceLabel}
            </button>
          ) : null
        ) : (
          <button type="button" className="clp-button clp-button--secondary" onClick={onLogin}>
            Đăng nhập
          </button>
        )}
      </div>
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
          <p>76 bài, 516 từ vựng từ quyển 1 đến quyển 6. Lật thẻ, học, kiểm tra và ghép thẻ.</p>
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
          <button type="button" className="clp-button home-hub-action" onClick={onDictionary}>
            {signedIn ? 'Tra từ' : 'Đăng nhập để tra từ'}
          </button>
        </article>
      </div>
      <div className="cultural-landmarks" aria-hidden="true" />
    </section>
  );
}
