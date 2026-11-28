import { useState } from 'react';
import { ApiError } from '../api/client';
import { dictionaryClient, type DictionaryEntry } from '../dictionary/client';
import { studentError } from '../ui-vi';
import { curriculumApi, type DictionarySelection, type LessonDocument } from './api';

/**
 * M3 (minimal DICT06): teacher picks dictionary senses and adds them to the
 * lesson as frozen vocabulary items. Server-side checks decide visibility,
 * authorship, revisions and limits; this panel only collects the selection.
 */
export function DictionaryPicker({
  lessonId,
  document,
  dirty,
  onAdded,
  onExpired,
}: {
  lessonId: string;
  document: LessonDocument;
  dirty: boolean;
  onAdded: (next: LessonDocument, message: string) => void;
  onExpired: () => void;
}) {
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<DictionaryEntry[]>([]);
  const [selected, setSelected] = useState<Map<string, DictionarySelection>>(new Map());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);

  async function search() {
    const q = term.trim();
    if (!q || busy) return;
    setBusy(true);
    setError('');
    try {
      const page = await dictionaryClient.search(
        new URLSearchParams({ q, sort: 'relevance', limit: '20' }),
        false,
      );
      setResults(page.items);
      setSearched(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onExpired();
      else setError(studentError(err, 'Không tìm được trong từ điển.'));
    } finally {
      setBusy(false);
    }
  }

  function toggle(entry: DictionaryEntry, senseId: string) {
    const next = new Map(selected);
    if (next.has(senseId)) next.delete(senseId);
    else next.set(senseId, { entryId: entry.publicId, senseId, entryRevision: entry.revision });
    setSelected(next);
  }

  async function add() {
    if (!selected.size || busy || dirty || !document.revision) return;
    setBusy(true);
    setError('');
    try {
      const result = await curriculumApi.addDictionaryItems(lessonId, document.revision, [
        ...selected.values(),
      ]);
      setSelected(new Map());
      onAdded(
        result,
        result.skipped
          ? `Đã thêm ${result.added} từ; ${result.skipped} từ đã có trong bài nên được bỏ qua.`
          : `Đã thêm ${result.added} từ từ điển vào bài học.`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onExpired();
      else if (err instanceof ApiError && err.status === 409)
        setError('Bài học hoặc mục từ vừa thay đổi. Hãy tải lại rồi chọn lại.');
      else setError(studentError(err, 'Không thêm được từ vào bài học.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="clp-panel" aria-labelledby="dictionary-picker-title">
      <h3 id="dictionary-picker-title">Thêm từ từ điển</h3>
      <p className="clp-muted">
        Chọn nghĩa tiếng Việt của mục từ. Từ được sao chép thành nội dung bài học; nếu từ điển sửa
        sau này, bài học và kết quả đã làm không bị thay đổi.
      </p>
      {dirty ? (
        <p className="clp-alert" role="status">
          Hãy lưu bài học trước khi thêm từ từ điển.
        </p>
      ) : null}
      <form
        className="clp-actions"
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <label className="clp-field">
          Tìm chữ Hán, pinyin hoặc nghĩa
          <input
            className="clp-input"
            value={term}
            maxLength={80}
            onChange={(event) => setTerm(event.target.value)}
          />
        </label>
        <button
          type="submit"
          className="clp-button clp-button--secondary"
          disabled={busy || !term.trim()}
        >
          Tìm
        </button>
      </form>
      {error ? (
        <p className="clp-alert" role="alert">
          {error}
        </p>
      ) : null}
      {searched && !results.length ? <p className="clp-muted">Không có mục từ phù hợp.</p> : null}
      <ul className="clp-list">
        {results.map((entry) => (
          <li key={entry.publicId}>
            <strong lang="zh-Hans">{entry.chinese}</strong>{' '}
            <span lang="zh-Latn">{entry.pinyin}</span>
            <ul>
              {entry.senses
                .filter((sense) => sense.vietnamese?.trim())
                .map((sense) => (
                  <li key={sense.publicId}>
                    <label>
                      <input
                        type="checkbox"
                        checked={selected.has(sense.publicId)}
                        onChange={() => toggle(entry, sense.publicId)}
                      />{' '}
                      {sense.vietnamese}
                    </label>
                  </li>
                ))}
            </ul>
          </li>
        ))}
      </ul>
      <p className="clp-actions">
        <button
          type="button"
          className="clp-button"
          disabled={!selected.size || busy || dirty}
          onClick={() => void add()}
        >
          {selected.size ? `Thêm ${selected.size} từ vào bài học` : 'Chọn từ để thêm'}
        </button>
      </p>
    </section>
  );
}
