import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  ExternalLink,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Rocket,
  Settings,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { BINANCE_ALPHA_UPCOMING } from '../data/marketSnapshot';
import {
  CHAIN_CONFIGS,
  fetchOnchainAlphaTransfers,
  isLikelySpamTransfer,
  readOnchainKeys,
  readWatchlist,
  resetWatchlistToDefaults,
  saveOnchainKeys,
  saveWatchlist,
} from '../utils/onchainAlpha';

function shortAddr(addr) {
  if (!addr || addr.length < 12) return addr || '';
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function formatUtc8(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-TW', {
    timeZone: 'Asia/Taipei',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatTokenQty(n) {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(2)}K`;
  if (n >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return n.toPrecision(4);
}

export default function BinanceAlphaRadarCard({ compact = false }) {
  const [watchlist, setWatchlist] = useState(readWatchlist);
  const [selectedAddr, setSelectedAddr] = useState(() => readWatchlist()[0]?.address || '');
  const [selectedChain, setSelectedChain] = useState('eth');
  const [onlyIncoming, setOnlyIncoming] = useState(false);
  const [hideSpam, setHideSpam] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorInfo, setErrorInfo] = useState(null);
  const [feedData, setFeedData] = useState(null);

  const [showKeyPanel, setShowKeyPanel] = useState(false);
  const [keysDraft, setKeysDraft] = useState(readOnchainKeys);
  const [showAddAddr, setShowAddAddr] = useState(false);
  const [newAddrLabel, setNewAddrLabel] = useState('');
  const [newAddrHex, setNewAddrHex] = useState('');

  const loadTransfers = useCallback(async (chain, address) => {
    if (!address) return;
    setLoading(true);
    setErrorInfo(null);
    try {
      const res = await fetchOnchainAlphaTransfers(chain, address);
      setFeedData(res);
    } catch (err) {
      setFeedData(null);
      setErrorInfo({ message: err.message, needsKey: Boolean(err.needsKey) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedAddr) {
      loadTransfers(selectedChain, selectedAddr);
    }
  }, [selectedChain, selectedAddr, loadTransfers]);

  const filteredItems = useMemo(() => {
    const raw = feedData?.items || [];
    return raw.filter((it) => {
      if (onlyIncoming && it.direction !== 'IN') return false;
      if (hideSpam && isLikelySpamTransfer(it)) return false;
      return true;
    });
  }, [feedData, onlyIncoming, hideSpam]);

  const handleSaveKeys = (e) => {
    e.preventDefault();
    saveOnchainKeys(keysDraft);
    setShowKeyPanel(false);
    loadTransfers(selectedChain, selectedAddr);
  };

  const handleAddAddress = (e) => {
    e.preventDefault();
    const hex = newAddrHex.trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(hex)) {
      setErrorInfo({ message: '請輸入正確的 0x 開頭 42 字元 EVM 地址', needsKey: false });
      return;
    }
    const next = [
      ...watchlist,
      {
        id: `watch-${Date.now()}`,
        label: newAddrLabel.trim() || `自訂監控 (${shortAddr(hex)})`,
        address: hex,
        note: '使用者自訂追蹤地址',
      },
    ];
    setWatchlist(next);
    saveWatchlist(next);
    setSelectedAddr(hex);
    setNewAddrLabel('');
    setNewAddrHex('');
    setShowAddAddr(false);
  };

  const handleRemoveAddress = (id, addr) => {
    if (watchlist.length <= 1) return;
    const next = watchlist.filter((w) => w.id !== id);
    setWatchlist(next);
    saveWatchlist(next);
    if (selectedAddr === addr) {
      setSelectedAddr(next[0]?.address || '');
    }
  };

  const activeWatch = watchlist.find((w) => w.address === selectedAddr) || watchlist[0];
  const chainCfg = CHAIN_CONFIGS[selectedChain];
  const visibleRows = compact ? filteredItems.slice(0, 5) : filteredItems.slice(0, 15);
  const officialItems = BINANCE_ALPHA_UPCOMING?.items || [];

  return (
    <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <Rocket className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            幣安 Alpha 鏈上地址空投雷達（真實鏈上轉帳監控）
          </h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
            直接讀取鏈上 EVM 地址的 ERC-20 / BEP-20 代幣異動，搶先辨識轉入新代幣、數量與 DexScreener 估值
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setShowKeyPanel((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl cws-elevated hover:opacity-85 font-semibold"
          >
            <Settings className="w-3.5 h-3.5" /> BSC/Base API Key
          </button>
          <button
            type="button"
            onClick={() => loadTransfers(selectedChain, selectedAddr)}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl font-semibold hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            刷新鏈上數據
          </button>
        </div>
      </div>

      {/* Optional API Key Panel for BSC / Base */}
      {showKeyPanel && (
        <form onSubmit={handleSaveKeys} className="cws-card rounded-xl p-3.5 space-y-3 text-xs border" style={{ borderColor: 'var(--border-strong)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              設定免費鏈上索引 Key（解鎖 BSC & Base 完整轉帳抓取；ETH 免 Key 已直接可用）
            </span>
            <div className="flex items-center gap-2">
              <a href="https://admin.moralis.com/" target="_blank" rel="noreferrer" className="underline" style={{ color: 'var(--accent)' }}>
                Moralis 免費 Key (免信用卡)
              </a>
              <a href="https://dev.blockscout.com/" target="_blank" rel="noreferrer" className="underline" style={{ color: 'var(--info)' }}>
                Blockscout 免費 Key
              </a>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span style={{ color: 'var(--text-secondary)' }}>Moralis API Key（推薦，1 組同時支援 BSC/ETH/Base）</span>
              <input
                type="password"
                value={keysDraft.moralisKey}
                onChange={(e) => setKeysDraft((k) => ({ ...k, moralisKey: e.target.value }))}
                placeholder="eyJhbGciOi..."
                className="cws-input rounded-lg px-2.5 py-1.5 w-full font-num"
              />
            </label>
            <label className="space-y-1">
              <span style={{ color: 'var(--text-secondary)' }}>或 Blockscout Multichain Key (`proapi_...`)</span>
              <input
                type="password"
                value={keysDraft.blockscoutKey}
                onChange={(e) => setKeysDraft((k) => ({ ...k, blockscoutKey: e.target.value }))}
                placeholder="proapi_..."
                className="cws-input rounded-lg px-2.5 py-1.5 w-full font-num"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowKeyPanel(false)} className="px-3 py-1.5 rounded-lg cws-elevated">
              取消
            </button>
            <button type="submit" className="px-3 py-1.5 rounded-lg font-bold" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}>
              儲存並立即查詢
            </button>
          </div>
        </form>
      )}

      {/* Watchlist Address Selector + Chain Tabs */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {watchlist.map((w) => {
            const active = w.address === selectedAddr;
            return (
              <div key={w.id} className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => setSelectedAddr(w.address)}
                  className="px-2.5 py-1.5 rounded-xl font-semibold transition text-left"
                  style={
                    active
                      ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent)' }
                      : { backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }
                  }
                >
                  {w.label} <span className="font-num opacity-75">({shortAddr(w.address)})</span>
                </button>
                {watchlist.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveAddress(w.id, w.address)}
                    className="ml-0.5 p-1 hover:opacity-75"
                    style={{ color: 'var(--text-muted)' }}
                    title="移除監控地址"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => setShowAddAddr((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl cws-elevated hover:opacity-85"
          >
            <Plus className="w-3.5 h-3.5" /> 新增監控地址
          </button>
          <button
            type="button"
            onClick={() => {
              const reset = resetWatchlistToDefaults();
              setWatchlist(reset);
              setSelectedAddr(reset[0]?.address || '');
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl cws-elevated hover:opacity-85"
            title="還原最新預設監控名單"
          >
            <RefreshCw className="w-3 h-3" /> 還原預設
          </button>
        </div>

        {showAddAddr && (
          <form onSubmit={handleAddAddress} className="cws-card rounded-xl p-3 flex flex-wrap items-center gap-2 text-xs">
            <input
              type="text"
              value={newAddrLabel}
              onChange={(e) => setNewAddrLabel(e.target.value)}
              placeholder="標籤名稱（例：Alpha 新備貨地址）"
              className="cws-input rounded-lg px-2.5 py-1.5 flex-1 min-w-[160px]"
            />
            <input
              type="text"
              value={newAddrHex}
              onChange={(e) => setNewAddrHex(e.target.value)}
              placeholder="0x 開頭錢包或合約地址"
              className="cws-input rounded-lg px-2.5 py-1.5 flex-[2] min-w-[220px] font-num"
            />
            <button type="submit" className="px-3 py-1.5 rounded-lg font-bold" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}>
              加入追蹤
            </button>
          </form>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {Object.values(CHAIN_CONFIGS).map((c) => {
              const active = selectedChain === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedChain(c.id)}
                  className="px-2.5 py-1 rounded-lg font-semibold transition"
                  style={
                    active
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                      : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }
                  }
                >
                  {c.shortLabel}
                </button>
              );
            })}
            <label className="inline-flex items-center gap-1 ml-2 cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={onlyIncoming}
                onChange={(e) => setOnlyIncoming(e.target.checked)}
                className="accent-emerald-400"
              />
              只看轉入 (IN)
            </label>
            <label className="inline-flex items-center gap-1 ml-1 cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
              <input
                type="checkbox"
                checked={hideSpam}
                onChange={(e) => setHideSpam(e.target.checked)}
                className="accent-emerald-400"
              />
              過濾垃圾空投
            </label>
          </div>

          {activeWatch && (
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`${chainCfg.explorerBase}/address/${activeWatch.address}#tokentxns`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg cws-elevated hover:opacity-85"
              >
                {selectedChain === 'bsc' ? 'BscScan' : selectedChain === 'base' ? 'Basescan' : 'Etherscan'} 實況 <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href={`https://intel.arkm.com/explorer/address/${activeWatch.address}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg cws-elevated hover:opacity-85"
              >
                Arkham 標籤 <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href="https://alpha123.uk/zh/"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold hover:opacity-85"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                alpha123.uk 中文版 <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href="https://x.com/alpha123uk"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg cws-elevated hover:opacity-85"
              >
                @alpha123uk (開搶前20分推播) <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>
      </div>

      {/* Live On-Chain Feed Result */}
      {errorInfo ? (
        <div className="cws-card rounded-xl p-3.5 text-xs space-y-2 border border-amber-500/30 bg-amber-500/10">
          <div className="flex items-start gap-2 text-amber-300 font-semibold">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorInfo.message}</span>
          </div>
          {errorInfo.needsKey && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowKeyPanel(true)}
                className="px-2.5 py-1 rounded-lg font-bold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }}
              >
                立即填入免費 Moralis / Blockscout Key
              </button>
              <a
                href={`${chainCfg.explorerBase}/address/${selectedAddr}#tokentxns`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg cws-elevated"
              >
                直接打開 {selectedChain.toUpperCase()} 區塊瀏覽器查看 <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>
      ) : loading ? (
        <div className="cws-card rounded-xl p-6 text-center text-xs flex items-center justify-center gap-2" style={{ color: 'var(--text-secondary)' }}>
          <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--accent)' }} />
          正在向 {chainCfg.label} 抓取 {shortAddr(selectedAddr)} 最新代幣轉帳紀錄...
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="cws-card rounded-xl p-4 text-xs text-center" style={{ color: 'var(--text-muted)' }}>
          {feedData
            ? `近期於 ${chainCfg.label} 查無符合篩選條件的轉帳（可取消勾選「只看轉入」或「過濾垃圾空投」查看全部 ${feedData.items?.length || 0} 筆）。`
            : '尚無資料'}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <span className="inline-flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5" style={{ color: 'var(--positive)' }} />
              資料來源：{feedData?.provider} ｜ 抓取時間：{formatUtc8(feedData?.fetchedAt)} (UTC+8)
            </span>
            <span>顯示 {visibleRows.length} / {filteredItems.length} 筆（總抓取 {feedData?.items?.length || 0} 筆）</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b text-left" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                  <th className="py-2 px-2">時間 (UTC+8)</th>
                  <th className="py-2 px-2">方向</th>
                  <th className="py-2 px-2">代幣</th>
                  <th className="py-2 px-2 text-right">數量</th>
                  <th className="py-2 px-2 text-right">Dex 估值</th>
                  <th className="py-2 px-2">對手方</th>
                  <th className="py-2 px-2 text-center">交易</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {visibleRows.map((tx, idx) => (
                  <tr key={`${tx.hash}-${idx}`} className="hover:bg-white/[0.02]">
                    <td className="py-2 px-2 font-num whitespace-nowrap">{formatUtc8(tx.timestamp)}</td>
                    <td className="py-2 px-2">
                      {tx.direction === 'IN' ? (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-bold text-[11px]">
                          <ArrowDownLeft className="w-3 h-3" /> 轉入
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-semibold text-[11px]">
                          <ArrowUpRight className="w-3 h-3" /> 轉出
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-2">
                      <div className="font-bold">{tx.symbol}</div>
                      <div className="text-[11px] truncate max-w-[140px]" style={{ color: 'var(--text-muted)' }}>
                        {tx.name}
                      </div>
                    </td>
                    <td className="py-2 px-2 text-right font-num font-semibold">{formatTokenQty(tx.amount)}</td>
                    <td className="py-2 px-2 text-right font-num">
                      {tx.usdValue !== null ? (
                        <span style={{ color: tx.usdValue >= 1000 ? 'var(--positive)' : 'var(--text-secondary)' }}>
                          ${tx.usdValue >= 1000 ? `${(tx.usdValue / 1000).toFixed(1)}K` : tx.usdValue.toFixed(0)}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>未開盤/無池</span>
                      )}
                    </td>
                    <td className="py-2 px-2 font-num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {shortAddr(tx.direction === 'IN' ? tx.from : tx.to)}
                    </td>
                    <td className="py-2 px-2 text-center">
                      <a
                        href={`${chainCfg.explorerBase}/tx/${tx.hash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 underline text-[11px]"
                        style={{ color: 'var(--accent)' }}
                      >
                        Tx <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Official Verified Announcements Summary + alpha123.uk access note */}
      <div className="cws-elevated rounded-xl p-3 text-xs space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">
            alpha123.uk 日曆與每日 09:00 掃描狀態（檢查：{BINANCE_ALPHA_UPCOMING?.checkedAt || 'Insufficient Data'}）
          </span>
          <a
            href="https://alpha123.uk/zh/"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 underline font-semibold"
            style={{ color: 'var(--accent)' }}
          >
            開啟 alpha123.uk/zh/ 即時日曆 <ExternalLink className="w-3 h-3" />
          </a>
        </div>
        {officialItems.length > 0 ? (
          <ul className="list-disc list-inside space-y-1" style={{ color: 'var(--text-secondary)' }}>
            {officialItems.map((it) => (
              <li key={it.id}>
                <strong>{it.symbol}</strong>（{it.token}）— {it.launchTimeUtc8} ｜ {it.source}
              </li>
            ))}
          </ul>
        ) : (
          <p style={{ color: 'var(--text-muted)' }}>
            說明：實測 <code className="font-num">alpha123.uk/api/data</code> 受 Cloudflare 反爬蟲防護（伺服器抓取回傳 403 Forbidden），無法透過背景自動繞過驗證；請直接點擊上方「alpha123.uk 中文版」查看今日與即將到來空投表，並搭配本頁「鏈上地址空投雷達」實時監控 <code className="font-num">0x93dE</code> 等地址異動。
          </p>
        )}
      </div>
    </div>
  );
}
