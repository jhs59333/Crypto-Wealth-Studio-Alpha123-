import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  countLocalAlphaEntries,
  createPrivateGist,
  findExistingSyncGist,
  inspectSyncGist,
  pullFromGist,
  pushToGist,
  readGistConfig,
  saveGistConfig,
} from '../utils/gistSync';

export default function CloudSyncModal({ isOpen, onClose, syncState, onSyncSuccess }) {
  const [token, setToken] = useState('');
  const [gistId, setGistId] = useState('');
  const [autoSync, setAutoSync] = useState(true);
  const [busyAction, setBusyAction] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const cfg = readGistConfig();
    setToken(cfg.token || '');
    setGistId(cfg.gistId || '');
    setAutoSync(cfg.autoSync !== false);
    setFeedback(null);
  }, [isOpen]);

  if (!isOpen) return null;

  const persistInputs = (overrides = {}) => {
    return saveGistConfig({
      token: token.trim(),
      gistId: gistId.trim(),
      autoSync,
      ...overrides,
    });
  };

  const handleFindExisting = async () => {
    setBusyAction('find');
    setFeedback(null);
    try {
      const found = await findExistingSyncGist(token);
      if (!found) {
        setFeedback({
          type: 'info',
          text: '尚未在您的帳號找到現有的同步 Gist；若這是第一台設定的裝置，請直接點「建立新私人 Gist 並上傳」。',
        });
        return;
      }
      setGistId(found.id);
      persistInputs({ gistId: found.id });

      const localCount = countLocalAlphaEntries();
      const { cloudCount } = await inspectSyncGist(token, found.id);

      if (cloudCount === 0 && localCount > 0) {
        await pushToGist(token, found.id);
        onSyncSuccess?.('uploaded');
        setFeedback({
          type: 'success',
          text: `已綁定 Gist (${found.id.slice(0, 8)}…)！偵測到雲端尚無記帳資料而本機已有 ${localCount} 筆紀錄，已安全將本機資料上傳至雲端（手機重新整理即可看到）。`,
        });
        return;
      }

      if (localCount > 0 && cloudCount > 0) {
        const confirmPull = window.confirm(
          `本機已有 ${localCount} 筆 Alpha 記帳，雲端 Gist 也有 ${cloudCount} 筆。\n\n按「確定」＝以雲端覆蓋本機\n按「取消」＝保留本機（接著可點「立即上傳」覆寫雲端）`
        );
        if (!confirmPull) {
          setFeedback({
            type: 'info',
            text: `已綁定 Gist (${found.id.slice(0, 8)}…) 並保留本機 ${localCount} 筆紀錄；若要以本機為主同步到手機，請點下方「立即上傳（覆寫雲端）」。`,
          });
          return;
        }
      }

      await pullFromGist(token, found.id);
      onSyncSuccess?.('downloaded');
      setFeedback({
        type: 'success',
        text: `已自動偵測並綁定 Gist (${found.id.slice(0, 8)}…)，並將雲端最新記帳資料（${cloudCount} 筆）同步至本機！`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusyAction('');
    }
  };

  const handleCreateNew = async () => {
    setBusyAction('create');
    setFeedback(null);
    try {
      const res = await createPrivateGist(token);
      setGistId(res.gistId);
      persistInputs({ gistId: res.gistId });
      onSyncSuccess?.('uploaded');
      setFeedback({
        type: 'success',
        text: `已成功建立私人 Gist (${res.gistId.slice(0, 8)}…) 並完成首次上傳！換手機或電腦只要貼上同一組 Token 即可自動偵測綁定。`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusyAction('');
    }
  };

  const handlePush = async () => {
    setBusyAction('push');
    setFeedback(null);
    try {
      persistInputs();
      await pushToGist(token, gistId);
      onSyncSuccess?.('uploaded');
      setFeedback({ type: 'success', text: '已將本機最新記帳、掛單模擬與打卡狀態覆寫上傳至私人 Gist！' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusyAction('');
    }
  };

  const handlePull = async () => {
    setBusyAction('pull');
    setFeedback(null);
    try {
      persistInputs();
      await pullFromGist(token, gistId);
      onSyncSuccess?.('downloaded');
      setFeedback({ type: 'success', text: '已從私人 Gist 拉取最新資料並套用至本機！' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusyAction('');
    }
  };

  const handleCopyGistId = () => {
    if (!gistId.trim()) return;
    navigator.clipboard?.writeText(gistId.trim());
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1500);
  };

  const handleClearConfig = () => {
    if (!window.confirm('確定要清除此裝置上的 GitHub Token 與 Gist 綁定嗎？（不會刪除雲端 Gist 或本機記帳資料）')) {
      return;
    }
    setToken('');
    setGistId('');
    saveGistConfig({ token: '', gistId: '', lastSyncedAt: '', lastSyncDirection: '' });
    setFeedback({ type: 'info', text: '已解除此裝置的雲端同步綁定。' });
  };

  const cfg = readGistConfig();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-4 backdrop-blur-sm">
      <div className="cws-panel rounded-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto p-4 sm:p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center gap-2">
            <Cloud className="w-5 h-5" style={{ color: 'var(--accent)' }} />
            <div>
              <h3 className="text-base font-bold">GitHub 私人 Gist 雲端同步</h3>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                跨裝置同步 Alpha123 多帳號記帳、模擬掛單、紀律打卡與主題設定
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:opacity-75">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status Summary */}
        <div className="cws-card rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <div className="font-semibold">
              目前狀態：{syncState?.label || (cfg.gistId ? '已綁定私人 Gist' : '尚未設定')}
            </div>
            <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {cfg.lastSyncedAt
                ? `上次同步：${new Date(cfg.lastSyncedAt).toLocaleString('zh-TW', { hour12: false })}`
                : 'Token 僅安全儲存在您目前裝置的瀏覽器本地，不會寫入 GitHub 公開倉庫。'}
            </div>
          </div>
          {cfg.gistId && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" /> 已綁定
            </span>
          )}
        </div>

        {/* Quick Tutorial */}
        <div className="cws-elevated rounded-xl p-3 space-y-1.5 text-xs">
          <div className="font-semibold flex items-center justify-between gap-2">
            <span>30 秒首次設定教學（只需設定一次）：</span>
            <a
              href="https://github.com/settings/tokens/new?scopes=gist&description=CWS-Alpha123-Sync"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              取得 gist Token <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <ol className="list-decimal list-inside space-y-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            <li>點右上角「取得 gist Token」登入 GitHub，Expiration 可選 <strong>No expiration</strong> 或 1 年，確認僅勾選 <strong>gist</strong> 權限後按 Generate token 並複製。</li>
            <li><strong>第一台裝置（例如手機）</strong>：貼上 Token ➔ 點「建立私人 Gist 並上傳」。</li>
            <li><strong>第二台裝置（例如電腦）</strong>：貼上同一組 Token ➔ 點「自動偵測並拉取」即可直接打通！</li>
          </ol>
        </div>

        {/* Form */}
        <div className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-semibold flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              GitHub Personal Access Token（僅需 <code className="font-num">gist</code> 權限）
            </span>
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
              className="cws-input rounded-xl px-3 py-2 w-full font-num"
            />
          </label>

          <label className="block space-y-1">
            <span className="font-semibold">私人 Gist ID（第二台裝置可留空，直接按下方自動偵測）</span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={gistId}
                onChange={(e) => setGistId(e.target.value)}
                placeholder="建立或自動偵測後自動填入"
                className="cws-input rounded-xl px-3 py-2 w-full font-num"
              />
              {gistId && (
                <button
                  type="button"
                  onClick={handleCopyGistId}
                  className="px-2.5 py-2 rounded-xl cws-elevated hover:opacity-80 shrink-0"
                  title="複製 Gist ID"
                >
                  {copiedId ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                </button>
              )}
            </div>
          </label>

          <label className="flex items-center justify-between cws-card rounded-xl px-3 py-2.5 cursor-pointer">
            <div>
              <div className="font-semibold">開啟自動雙向同步</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                打開網頁自動檢查雲端更新；記帳／打卡變動後約 1.5 秒自動上傳
              </div>
            </div>
            <input
              type="checkbox"
              checked={autoSync}
              onChange={(e) => {
                const next = e.target.checked;
                setAutoSync(next);
                persistInputs({ autoSync: next });
              }}
              className="w-4 h-4 accent-emerald-400"
            />
          </label>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <button
            type="button"
            disabled={!token.trim() || !!busyAction}
            onClick={handleFindExisting}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl font-semibold cws-elevated hover:opacity-90 disabled:opacity-45"
          >
            {busyAction === 'find' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            自動偵測並拉取雲端
          </button>

          <button
            type="button"
            disabled={!token.trim() || !!busyAction}
            onClick={handleCreateNew}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl font-semibold disabled:opacity-45"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            {busyAction === 'create' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            建立新私人 Gist 並上傳
          </button>

          <button
            type="button"
            disabled={!token.trim() || !gistId.trim() || !!busyAction}
            onClick={handlePush}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl font-semibold cws-card hover:opacity-90 disabled:opacity-45"
          >
            {busyAction === 'push' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudUpload className="w-4 h-4" />}
            立即上傳（覆寫雲端）
          </button>

          <button
            type="button"
            disabled={!token.trim() || !gistId.trim() || !!busyAction}
            onClick={handlePull}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl font-semibold cws-card hover:opacity-90 disabled:opacity-45"
          >
            {busyAction === 'pull' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudDownload className="w-4 h-4" />}
            立即拉取（覆寫本機）
          </button>
        </div>

        {feedback && (
          <div
            className={`rounded-xl p-3 text-xs border ${
              feedback.type === 'error'
                ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                : feedback.type === 'success'
                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                : 'bg-sky-500/10 text-sky-300 border-sky-500/30'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {(cfg.token || cfg.gistId) && (
          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={handleClearConfig}
              className="inline-flex items-center gap-1 text-[11px] hover:underline"
              style={{ color: 'var(--negative)' }}
            >
              <Trash2 className="w-3.5 h-3.5" /> 解除此裝置綁定
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
