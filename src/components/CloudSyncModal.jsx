import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  collectLocalSyncPayload,
  countLocalAlphaEntries,
  createPrivateGist,
  findExistingSyncGist,
  importFullLocalBackup,
  inspectSyncGist,
  pullFromGist,
  pushToGist,
  readGistConfig,
  saveGistConfig,
  summarizeSyncPayload,
} from '../utils/gistSync';
import { ConfirmDialog, ModalShell } from './ui/Primitives';

function fmtSyncTime(iso) {
  if (!iso) return '無紀錄';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString('zh-TW', {
    timeZone: 'Asia/Taipei',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export default function CloudSyncModal({ isOpen, onClose, syncState, onSyncSuccess }) {
  const [token, setToken] = useState('');
  const [gistId, setGistId] = useState('');
  const [autoSync, setAutoSync] = useState(true);
  const [busyAction, setBusyAction] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [copiedId, setCopiedId] = useState(false);
  const [diffState, setDiffState] = useState({ loading: false, error: '', local: null, cloud: null });
  const [confirmDialog, setConfirmDialog] = useState(null);
  const backupFileInputRef = useRef(null);

  const askConfirm = (opts) =>
    new Promise((resolve) => {
      setConfirmDialog({
        ...opts,
        onConfirm: () => {
          setConfirmDialog(null);
          resolve(true);
        },
        onCancel: () => {
          setConfirmDialog(null);
          resolve(false);
        },
      });
    });

  const loadDiffPreview = useCallback(async (tk, gid) => {
    const localSummary = summarizeSyncPayload(collectLocalSyncPayload());
    if (!tk?.trim() || !gid?.trim()) {
      setDiffState({ loading: false, error: '', local: localSummary, cloud: null });
      return;
    }
    setDiffState({ loading: true, error: '', local: localSummary, cloud: null });
    try {
      const { cloudPayload } = await inspectSyncGist(tk.trim(), gid.trim());
      setDiffState({
        loading: false,
        error: '',
        local: localSummary,
        cloud: summarizeSyncPayload(cloudPayload),
      });
    } catch (err) {
      setDiffState({
        loading: false,
        error: err?.message || '無法讀取雲端差異',
        local: localSummary,
        cloud: null,
      });
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const cfg = readGistConfig();
    setToken(cfg.token || '');
    setGistId(cfg.gistId || '');
    setAutoSync(cfg.autoSync !== false);
    setFeedback(null);
    loadDiffPreview(cfg.token || '', cfg.gistId || '');
  }, [isOpen, loadDiffPreview]);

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
        loadDiffPreview(token, found.id);
        setFeedback({
          type: 'success',
          text: `已綁定 Gist (${found.id.slice(0, 8)}…)！偵測到雲端尚無記帳資料而本機已有 ${localCount} 筆紀錄，已安全將本機資料上傳至雲端。`,
        });
        return;
      }

      if (localCount > 0 && cloudCount > 0) {
        const confirmPull = await askConfirm({
          title: '偵測到雙邊皆有 Alpha 記帳',
          message: `本機已有 ${localCount} 筆 Alpha 記帳，雲端 Gist 也有 ${cloudCount} 筆。\n\n確認＝以雲端覆蓋本機\n取消＝保留本機（接著可點「立即上傳」覆寫雲端）`,
          confirmLabel: '以雲端覆蓋',
          cancelLabel: '保留本機',
          tone: 'accent',
        });
        if (!confirmPull) {
          loadDiffPreview(token, found.id);
          setFeedback({
            type: 'info',
            text: `已綁定 Gist (${found.id.slice(0, 8)}…) 並保留本機 ${localCount} 筆紀錄；若要以本機為主同步到手機，請點下方「立即上傳（覆寫雲端）」。`,
          });
          return;
        }
      }

      await pullFromGist(token, found.id);
      onSyncSuccess?.('downloaded');
      loadDiffPreview(token, found.id);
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
      loadDiffPreview(token, res.gistId);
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
      const cloudMs = diffState.cloud?.updatedAt ? Date.parse(diffState.cloud.updatedAt) : 0;
      const localMs = diffState.local?.updatedAt ? Date.parse(diffState.local.updatedAt) : 0;
      if (cloudMs > localMs + 1000) {
        const proceed = await askConfirm({
          title: '確認覆寫較新的雲端備份',
          message: `注意：雲端快照時間（${fmtSyncTime(diffState.cloud.updatedAt)}）比本機（${fmtSyncTime(diffState.local.updatedAt)}）更新，確定要以本機資料覆蓋雲端嗎？`,
          confirmLabel: '確認覆寫',
          tone: 'danger',
        });
        if (!proceed) {
          setBusyAction('');
          return;
        }
      }
      await pushToGist(token, gistId);
      onSyncSuccess?.('uploaded');
      loadDiffPreview(token, gistId);
      setFeedback({ type: 'success', text: '已將本機最新持倉、掛單、Alpha 帳本與設定覆寫上傳至私人 Gist！' });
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
      loadDiffPreview(token, gistId);
      setFeedback({ type: 'success', text: '已從私人 Gist 拉取最新資料並套用至本機！' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusyAction('');
    }
  };

  const handleExportFullBackup = () => {
    const payload = collectLocalSyncPayload();
    const todayIso = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cws-v17-full-backup-${todayIso}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback({ type: 'success', text: `已匯出全站單檔 JSON 備份（cws-v17-full-backup-${todayIso}.json）。` });
  };

  const handleImportFullBackup = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target?.result || ''));
        const summary = summarizeSyncPayload(parsed);
        if (!parsed?.data) {
          throw new Error('備份檔缺少 data 物件');
        }
        const ok = await askConfirm({
          title: '確認還原全站 JSON 備份',
          message: `時間戳：${fmtSyncTime(summary.updatedAt)}\nAlpha：${summary.alphaAccountCount} 帳號 / ${summary.alphaEntryCount} 筆\n自訂掛單：${summary.customOrderCount} 筆｜交易紀錄：${summary.tradeHistoryCount} 筆\n\n將覆蓋目前瀏覽器本機狀態。`,
          confirmLabel: '確定還原',
          tone: 'danger',
        });
        if (!ok) return;
        const applied = importFullLocalBackup(parsed);
        onSyncSuccess?.('downloaded');
        loadDiffPreview(token, gistId);
        setFeedback({
          type: 'success',
          text: `已成功還原全站備份（${applied.alphaAccountCount} 帳號 / ${applied.alphaEntryCount} 筆 Alpha、${applied.customOrderCount} 筆掛單、${applied.tradeHistoryCount} 筆流水）！`,
        });
      } catch (err) {
        setFeedback({ type: 'error', text: `還原失敗：${err?.message || 'JSON 解析錯誤'}` });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCopyGistId = () => {
    if (!gistId.trim()) return;
    navigator.clipboard?.writeText(gistId.trim())?.catch(() => {});
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1500);
  };

  const handleClearConfig = async () => {
    const ok = await askConfirm({
      title: '解除裝置雲端同步綁定',
      message: '確定要清除此裝置上的 GitHub Token 與 Gist 綁定嗎？（不會刪除雲端 Gist 或本機記帳資料）',
      confirmLabel: '確認解除',
      tone: 'danger',
    });
    if (!ok) return;
    setToken('');
    setGistId('');
    saveGistConfig({ token: '', gistId: '', lastSyncedAt: '', lastSyncDirection: '' });
    loadDiffPreview('', '');
    setFeedback({ type: 'info', text: '已解除此裝置的雲端同步綁定。' });
  };

  const cfg = readGistConfig();

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="GitHub Gist 雲端同步與本機備份"
      maxWidthClass="max-w-lg"
      className="p-5 space-y-4"
    >
        <div className="flex items-center justify-between border-b pb-3.5" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl cws-elevated shrink-0" style={{ color: 'var(--accent)' }}>
              <Cloud className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-base font-bold">GitHub 私人 Gist 雲端同步 ＋ 全站單檔備份</h3>
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                跨裝置同步雙帳戶持倉、自訂掛單、Alpha 帳本、警報規則與幣別設定
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉雲端同步視窗"
            className="p-1.5 rounded-lg cws-elevated hover:opacity-75"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Full-Site Local Backup (no GitHub Token required) */}
        <div className="cws-card rounded-xl p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold">全站本機 JSON 單檔備份／還原（免 Token）</div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                一鍵打包所有分頁狀態，方便換機或離線封存
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleExportFullBackup}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold cws-elevated hover:opacity-85"
              >
                <Download className="w-3.5 h-3.5" /> 匯出全站 JSON
              </button>
              <button
                type="button"
                onClick={() => backupFileInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <Upload className="w-3.5 h-3.5" /> 還原全站
              </button>
              <input
                ref={backupFileInputRef}
                type="file"
                accept=".json"
                onChange={handleImportFullBackup}
                className="hidden"
              />
            </div>
          </div>
        </div>

        {/* Status Summary & Local vs Cloud Diff Preview */}
        <div className="cws-card rounded-xl p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold">
                目前狀態：{syncState?.label || (cfg.gistId ? '已綁定私人 Gist' : '尚未設定')}
              </div>
              <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {cfg.lastSyncedAt
                  ? `上次同步：${new Date(cfg.lastSyncedAt).toLocaleString('zh-TW', { hour12: false })}`
                  : 'Token 僅安全儲存在您目前裝置的瀏覽器本地。'}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {cfg.gistId && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold cws-badge-pos">
                  <CheckCircle2 className="w-3.5 h-3.5" /> 已綁定
                </span>
              )}
              {token.trim() && gistId.trim() && (
                <button
                  type="button"
                  onClick={() => loadDiffPreview(token, gistId)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] cws-elevated hover:opacity-85"
                >
                  <RefreshCw className={`w-3 h-3 ${diffState.loading ? 'animate-spin' : ''}`} />
                  檢視差異
                </button>
              )}
            </div>
          </div>

          {diffState.local && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
              <div className="cws-elevated rounded-lg p-2 space-y-0.5">
                <div className="font-bold" style={{ color: 'var(--accent)' }}>本機裝置</div>
                <div className="font-num" style={{ color: 'var(--text-muted)' }}>
                  更新：{fmtSyncTime(diffState.local.updatedAt)}
                </div>
                <div className="font-num">
                  Alpha：{diffState.local.alphaAccountCount} 號 / {diffState.local.alphaEntryCount} 筆
                </div>
                <div className="font-num">
                  掛單 {diffState.local.customOrderCount} · 流水 {diffState.local.tradeHistoryCount} · 警報 {diffState.local.alertRuleCount}
                </div>
              </div>
              <div className="cws-elevated rounded-lg p-2 space-y-0.5">
                <div className="font-bold" style={{ color: 'var(--info)' }}>雲端 Gist</div>
                {diffState.loading ? (
                  <div style={{ color: 'var(--text-muted)' }}>讀取雲端快照中...</div>
                ) : diffState.cloud ? (
                  <>
                    <div className="font-num" style={{ color: 'var(--text-muted)' }}>
                      更新：{fmtSyncTime(diffState.cloud.updatedAt)}
                    </div>
                    <div className="font-num">
                      Alpha：{diffState.cloud.alphaAccountCount} 號 / {diffState.cloud.alphaEntryCount} 筆
                    </div>
                    <div className="font-num">
                      掛單 {diffState.cloud.customOrderCount} · 流水 {diffState.cloud.tradeHistoryCount} · 警報 {diffState.cloud.alertRuleCount}
                    </div>
                  </>
                ) : (
                  <div style={{ color: 'var(--text-muted)' }}>
                    {diffState.error || '填入 Token 與 Gist ID 後可比對差異'}
                  </div>
                )}
              </div>
            </div>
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
            <li>點右上角「取得 gist Token」登入 GitHub，確認僅勾選 <strong>gist</strong> 權限後按 Generate token 並複製。</li>
            <li><strong>第一台裝置</strong>：貼上 Token ➔ 點「建立私人 Gist 並上傳」。</li>
            <li><strong>第二台裝置</strong>：貼上同一組 Token ➔ 點「自動偵測並拉取」即可打通！</li>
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
                  {copiedId ? <CheckCircle2 className="w-4 h-4" style={{ color: 'var(--positive)' }} /> : <Copy className="w-4 h-4" />}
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
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl font-semibold cws-card hover:opacity-90 disabled:opacity-45"
          >
            {busyAction === 'push' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudUpload className="w-4 h-4" />}
            立即上傳（覆寫雲端）
          </button>

          <button
            type="button"
            disabled={!token.trim() || !gistId.trim() || !!busyAction}
            onClick={handlePull}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl font-semibold cws-card hover:opacity-90 disabled:opacity-45"
          >
            {busyAction === 'pull' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudDownload className="w-4 h-4" />}
            立即拉取（覆寫本機）
          </button>
        </div>

        {feedback && (
          <div
            className={`rounded-xl p-3 text-xs sm:text-sm ${
              feedback.type === 'error'
                ? 'cws-badge-neg'
                : feedback.type === 'success'
                ? 'cws-badge-pos'
                : 'cws-badge-info'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {(cfg.token || cfg.gistId) && (
          <div className="flex justify-end pt-3 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            <button
              type="button"
              onClick={handleClearConfig}
              className="inline-flex items-center gap-1 text-[11px] font-medium hover:underline"
              style={{ color: 'var(--negative)' }}
            >
              <Trash2 className="w-3.5 h-3.5" /> 解除此裝置綁定
            </button>
          </div>
        )}
      <ConfirmDialog
        isOpen={Boolean(confirmDialog)}
        title={confirmDialog?.title}
        message={confirmDialog?.message}
        confirmLabel={confirmDialog?.confirmLabel}
        cancelLabel={confirmDialog?.cancelLabel}
        tone={confirmDialog?.tone}
        onConfirm={confirmDialog?.onConfirm}
        onCancel={confirmDialog?.onCancel}
      />
    </ModalShell>
  );
}
