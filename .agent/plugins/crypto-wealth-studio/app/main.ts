import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';

type TabId = 'quotes' | 'radar' | 'agents' | 'news';

interface CoinQuote {
  symbol: string;
  pair: string;
  name: string;
  exchange: string;
  group: string;
  decimals: number;
  price: number;
  change24h: number;
  source: string;
}

interface DeepOrder {
  id: string;
  symbol: string;
  label: string;
  limitPrice: number;
  qty: number;
  note: string;
  spotPrice: number | null;
  distancePct: number | null;
  costUsd: number;
}

interface StudioState {
  loading: boolean;
  error: string;
  toast: string;
  activeTab: TabId;
  autoRefreshQuotes: boolean;
  autoRefreshNews: boolean;
  busyQuotes: boolean;
  busyRadar: boolean;
  busyAgent: boolean;
  busyNews: boolean;
  busySync: boolean;
  onlyIncoming: boolean;
  hideSpam: boolean;
  showSettings: boolean;
  showGistSettings: boolean;
  showAddAddr: boolean;
  selectedChain: 'eth' | 'bsc' | 'base';
  selectedAddress: string;
  selectedDate: string;
  data: any;
}

const state: StudioState = {
  loading: true,
  error: '',
  toast: '',
  activeTab: 'quotes',
  autoRefreshQuotes: true,
  autoRefreshNews: true,
  busyQuotes: false,
  busyRadar: false,
  busyAgent: false,
  busyNews: false,
  busySync: false,
  onlyIncoming: false,
  hideSpam: true,
  showSettings: false,
  showGistSettings: false,
  showAddAddr: false,
  selectedChain: 'eth',
  selectedAddress: '',
  selectedDate: '',
  data: null,
};

const app = new App({ name: 'Crypto Wealth Studio', version: '1.0.0' }, {});
let toastTimer: number | undefined;
let quoteTimer: number | undefined;
let newsTimer: number | undefined;

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(msg: string) {
  state.toast = msg;
  render();
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    state.toast = '';
    render();
  }, 2600);
}

function formatUsd(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '-';
  if (val > 0 && val < 0.01) return `$${val.toPrecision(4)}`;
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function formatTokenQty(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(2)}K`;
  if (n >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return n.toPrecision(4);
}

function formatUtc8(iso: string): string {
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

function applyTheme(ctx: any) {
  if (ctx?.theme) {
    applyDocumentTheme(ctx.theme);
    document.documentElement.setAttribute('data-theme', ctx.theme);
  }
  if (ctx?.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }
}

function buildBrief(section: 'all' | TabId): string {
  const d = state.data;
  if (!d) return '';
  const meta = d.meta || {};
  const lines: string[] = [
    `📊 **Crypto Wealth Studio × Alpha123 同步戰報**`,
    `- 戰情基準：${meta.baselineDate || '-'} ｜ 數據同步：${meta.updatedAt || '-'} ｜ 熊市第 ${meta.bearMarketDay ?? '-'} 天`,
  ];

  if (section === 'all' || section === 'quotes') {
    const coins: CoinQuote[] = d.quotes?.coins || [];
    lines.push('', `### 1. 6 幣即時報價 (${d.quotes?.liveMode || 'snapshot'})`);
    for (const c of coins) {
      const sign = c.change24h >= 0 ? '+' : '';
      lines.push(`- **${c.symbol}**：${formatUsd(c.price, c.decimals)} (${sign}${c.change24h.toFixed(2)}%)`);
    }
    const orders: DeepOrder[] =
      d.cloudSync?.ok && Array.isArray(d.cloudSync.customOrders) && d.cloudSync.customOrders.length > 0
        ? d.cloudSync.customOrders
        : d.portfolioBaseline?.deepWaterOrders || [];
    if (orders.length > 0) {
      lines.push('', `**深水掛單距現價：**`);
      for (const o of orders) {
        const dist = o.distancePct !== null ? `${o.distancePct.toFixed(2)}%` : '-';
        lines.push(`- ${o.label} ($${o.limitPrice.toLocaleString('en-US')} × ${o.qty})：距現價 ${dist}`);
      }
    }
    if (d.cloudSync?.ok) {
      const cs = d.cloudSync;
      lines.push(
        '',
        `**實盤雙帳戶快照 (Gist 唯讀同步)：** 總淨值 ${formatUsd(cs.dualAccountTotalUsd, 2)}（幣安現金 $${cs.binanceCashUsd} / OKX 現金 $${cs.okxCashUsd}）`
      );
      for (const p of cs.positionsSummary || []) {
        const sign = p.pnlUsd >= 0 ? '+' : '';
        lines.push(
          `  - ${p.symbol}: ${p.held} 顆（均價 $${p.avgPrice} · 現值 ${formatUsd(p.spotValueUsd, 2)} · 損益 ${sign}$${p.pnlUsd}）`
        );
      }
      if (Array.isArray(cs.alphaAccounts) && cs.alphaAccounts.length > 0) {
        lines.push('**Alpha 帳號 15 日滾動積分：**');
        for (const a of cs.alphaAccounts) {
          lines.push(
            `  - ${a.name}：${a.rolling15Net} 分（${a.todayDone ? '今日已刷' : '待刷'} · 明日T-14 ${a.expiringTomorrow}）`
          );
        }
      }
    }
  }

  if (section === 'all' || section === 'radar') {
    const scan = d.radar?.scan;
    const upcoming = d.radar?.upcoming;
    lines.push('', `### 2. 幣安 Alpha 鏈上空投雷達`);
    if (upcoming?.statusNote) {
      lines.push(`- 官方預告檢核 (${upcoming.checkedAt || '-'})：${upcoming.statusNote}`);
    }
    if (scan?.ok) {
      const filtered = (scan.items || []).filter((it: any) => {
        if (state.onlyIncoming && it.direction !== 'IN') return false;
        if (state.hideSpam && it.isSpam) return false;
        return true;
      });
      lines.push(
        `- 鏈上掃描：${scan.chainLabel} \`${scan.address}\`（${scan.provider}，顯示 ${filtered.length} 筆）`
      );
      for (const tx of filtered.slice(0, 6)) {
        const val = tx.usdValue !== null ? ` ≈ ${formatUsd(tx.usdValue, 2)}` : '';
        lines.push(
          `  - [${tx.direction}] **${tx.symbol}** × ${formatTokenQty(tx.amount)}${val} (${formatUtc8(tx.timestamp)})`
        );
      }
    } else if (scan?.error) {
      lines.push(`- 鏈上狀態：${scan.error}`);
    }
  }

  if (section === 'all' || section === 'agents') {
    const rep = d.agentReport;
    if (rep?.archive) {
      lines.push('', rep.markdownBrief);
    }
  }

  if (section === 'all' || section === 'news') {
    const news = d.news || {};
    lines.push('', `### 3. 每小時即時快訊 (${news.liveMode || 'snapshot'})`);
    for (const item of (news.liveItems || []).slice(0, 5)) {
      lines.push(`- [${item.source}] **${item.title}** (${formatUtc8(item.publishedAt)})`);
    }
    if (Array.isArray(news.curatedItems) && news.curatedItems.length > 0) {
      lines.push('', `**中文戰情精選與掛單傳導：**`);
      for (const c of news.curatedItems.slice(0, 5)) {
        lines.push(`- [${c.sentiment}] ${c.title} → ${c.transmission}`);
      }
    }
  }

  return lines.join('\n');
}

async function syncToChat(section: 'all' | TabId, mode: 'message' | 'context' | 'copy') {
  const brief = buildBrief(section);
  if (!brief) return;

  if (mode === 'copy') {
    try {
      await navigator.clipboard.writeText(brief);
      showToast('已複製戰報到剪貼簿');
    } catch {
      showToast('剪貼簿權限受限，請手動選取');
    }
    return;
  }

  state.busySync = true;
  render();
  try {
    if (mode === 'context') {
      await app.updateModelContext({
        content: [{ type: 'text', text: brief }],
      });
      showToast('已附加為下次對話 Context');
    } else {
      const res = await app.sendMessage({
        role: 'user',
        content: [{ type: 'text', text: brief }],
      });
      if (res?.isError) {
        showToast('宿主拒絕發送訊息');
      } else {
        showToast('已同步戰報到目前對話');
      }
    }
  } catch (err: any) {
    showToast(`同步失敗：${err?.message || '未知錯誤'}`);
  } finally {
    state.busySync = false;
    render();
  }
}

async function handleRefreshQuotes(silent = false) {
  if (!app.getHostCapabilities()?.serverTools) return;
  if (!silent) {
    state.busyQuotes = true;
    render();
  }
  try {
    const res = await app.callServerTool({
      name: 'refresh_quotes',
      arguments: {},
    });
    if (!res.isError && res.structuredContent && state.data) {
      const sc: any = res.structuredContent;
      state.data.meta = sc.meta || state.data.meta;
      state.data.quotes = sc.quotes || state.data.quotes;
      state.data.corridorThresholds = sc.corridorThresholds || state.data.corridorThresholds;
      if (state.data.portfolioBaseline) {
        state.data.portfolioBaseline.deepWaterOrders = sc.deepWaterOrders || [];
      }
      if (sc.cloudSync) {
        state.data.cloudSync = sc.cloudSync;
      }
      if (!silent) showToast('報價已更新');
    }
  } catch (err: any) {
    if (!silent) showToast(`報價更新失敗：${err?.message || ''}`);
  } finally {
    state.busyQuotes = false;
    render();
  }
}

async function handleScanRadar() {
  if (!app.getHostCapabilities()?.serverTools) return;
  state.busyRadar = true;
  render();
  try {
    const res = await app.callServerTool({
      name: 'scan_alpha_radar',
      arguments: {
        chain: state.selectedChain,
        address: state.selectedAddress,
      },
    });
    if (res.structuredContent && state.data) {
      const sc: any = res.structuredContent;
      state.data.radar = {
        ...state.data.radar,
        upcoming: sc.upcoming || state.data.radar.upcoming,
        watchlist: sc.watchlist || state.data.radar.watchlist,
        scan: sc.scan,
      };
    }
  } catch (err: any) {
    showToast(`鏈上掃描失敗：${err?.message || ''}`);
  } finally {
    state.busyRadar = false;
    render();
  }
}

async function handleLoadAgentDate(date: string) {
  if (!app.getHostCapabilities()?.serverTools) return;
  state.selectedDate = date;
  state.busyAgent = true;
  render();
  try {
    const res = await app.callServerTool({
      name: 'get_agent_report',
      arguments: { date },
    });
    if (!res.isError && res.structuredContent && state.data) {
      state.data.agentReport = res.structuredContent;
    }
  } catch (err: any) {
    showToast(`讀取報告失敗：${err?.message || ''}`);
  } finally {
    state.busyAgent = false;
    render();
  }
}

async function handleSaveSettings(payload: Record<string, unknown>) {
  if (!app.getHostCapabilities()?.serverTools) return;
  try {
    const res = await app.callServerTool({
      name: 'save_radar_settings',
      arguments: payload,
    });
    if (res.isError) {
      const msg = res.content?.[0] && 'text' in res.content[0] ? res.content[0].text : '儲存失敗';
      showToast(String(msg));
      return false;
    }
    const sc: any = res.structuredContent || {};
    if (state.data) {
      if (sc.watchlist) state.data.radar.watchlist = sc.watchlist;
      if (sc.savedConfig) state.data.savedConfig = sc.savedConfig;
      if (sc.cloudSync) state.data.cloudSync = sc.cloudSync;
    }
    showToast('已儲存雷達設定');
    return true;
  } catch (err: any) {
    showToast(`儲存失敗：${err?.message || ''}`);
    return false;
  }
}

async function handleOpenSnapshotFile() {
  const pathStr = state.data?.snapshotPath;
  if (!pathStr) return;
  const normalized = pathStr.replace(/\\/g, '/');
  const uri = normalized.startsWith('/') ? `file://${normalized}` : `file:///${normalized}`;
  try {
    const result = await app.request(
      {
        method: 'com.google.antigravity/toggle-aux-pane',
        params: { tabType: 'fileView', uri },
      },
      z.object({ isError: z.boolean().optional() }).passthrough()
    );
    if (result?.isError) {
      showToast('無法於側邊欄開啟檔案');
    }
  } catch {
    showToast('目前檢視模式不支援開啟檔案分頁');
  }
}

async function handleRefreshNews(force = true, silent = false) {
  if (!app.getHostCapabilities()?.serverTools) return;
  if (!silent) {
    state.busyNews = true;
    render();
  }
  try {
    const res = await app.callServerTool({
      name: 'fetch_live_news',
      arguments: { force },
    });
    if (!res.isError && res.structuredContent && state.data) {
      state.data.news = res.structuredContent;
      if (!silent) showToast('每小時快訊已更新');
    }
  } catch (err: any) {
    if (!silent) showToast(`快訊更新失敗：${err?.message || ''}`);
  } finally {
    state.busyNews = false;
    render();
  }
}

function syncQuoteTimer() {
  if (quoteTimer) {
    window.clearInterval(quoteTimer);
    quoteTimer = undefined;
  }
  if (state.autoRefreshQuotes && state.data) {
    quoteTimer = window.setInterval(() => {
      if (state.activeTab === 'quotes' && !state.busyQuotes) {
        handleRefreshQuotes(true);
      }
    }, 15000);
  }
}

function syncNewsTimer() {
  if (newsTimer) {
    window.clearInterval(newsTimer);
    newsTimer = undefined;
  }
  if (state.autoRefreshNews && state.data) {
    newsTimer = window.setInterval(() => {
      if (!state.busyNews) {
        handleRefreshNews(true, true);
      }
    }, 60 * 60 * 1000);
  }
}

function renderQuotesTab(): string {
  const d = state.data;
  const coins: CoinQuote[] = d.quotes?.coins || [];
  const thresholds = d.corridorThresholds || {};
  const orders: DeepOrder[] =
    d.cloudSync?.ok && Array.isArray(d.cloudSync.customOrders) && d.cloudSync.customOrders.length > 0
      ? d.cloudSync.customOrders
      : d.portfolioBaseline?.deepWaterOrders || [];
  const bySymbol = d.quotes?.bySymbol || {};
  const cloudSync = d.cloudSync;

  const gistSettingsPanel = state.showGistSettings
    ? `
      <form class="agent-card" data-form="save-gist">
        <div class="section-title">GitHub Gist 唯讀同步（同步網頁真實持倉與 Alpha 積分）</div>
        <div class="form-row">
          <input class="input" type="password" name="gistToken" placeholder="GitHub Token (gist 權限，選填)" />
          <input class="input mono" type="text" name="gistId" placeholder="私人 Gist ID" />
        </div>
        <div class="cws-actions">
          <button class="btn btn-primary btn-sm" type="submit">連線測試並儲存</button>
          <button class="btn btn-sm" type="button" data-action="clear-gist">清除綁定</button>
          <button class="btn btn-sm" type="button" data-action="toggle-gist-settings">關閉</button>
        </div>
      </form>
    `
    : '';

  let cloudSyncCard = '';
  if (cloudSync?.ok) {
    const posRows = (cloudSync.positionsSummary || [])
      .map(
        (p: any) => `
          <span class="pill">
            <strong>${esc(p.symbol)}</strong> ${esc(p.held)} (${esc(formatUsd(p.spotValueUsd, 0))})
          </span>`
      )
      .join('');
    const alphaRows = (cloudSync.alphaAccounts || [])
      .map(
        (a: any) => `
          <div class="row-item">
            <div class="row-main">
              <span style="font-weight:600;">${esc(a.name)}</span>
              <span class="cws-badge ${a.todayDone ? 'live' : 'warn'}">${a.todayDone ? '今日已刷' : '待刷'}</span>
            </div>
            <div class="row-right font-num">
              <strong>${esc(a.rolling15Net)} 分</strong>
              <span class="row-sub">明日 ${esc(a.expiringTomorrow)}</span>
            </div>
          </div>`
      )
      .join('');
    cloudSyncCard = `
      <div class="agent-card" style="margin-top:8px;">
        <div class="section-head">
          <span class="section-title">實盤雙帳戶 × Alpha 積分（Gist 同步）</span>
          <span class="cws-badge live">總淨值 ${esc(formatUsd(cloudSync.dualAccountTotalUsd, 2))}</span>
        </div>
        <div class="row-sub">幣安現金 $${esc(cloudSync.binanceCashUsd)} · OKX 現金 $${esc(cloudSync.okxCashUsd)}</div>
        ${posRows ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;">${posRows}</div>` : ''}
        ${alphaRows ? `<div class="row-list" style="margin-top:6px;">${alphaRows}</div>` : ''}
      </div>
    `;
  } else if (cloudSync?.configured && cloudSync?.error) {
    cloudSyncCard = `<div class="err-box" style="margin-top:8px;">Gist 同步失敗：${esc(cloudSync.error)}</div>`;
  }

  const corridorHtml = ['BTC', 'ETH']
    .map((sym) => {
      const cfg = thresholds[sym];
      const price = bySymbol[sym]?.price;
      if (!cfg || !Number.isFinite(price)) return '';
      const span = cfg.high - cfg.low;
      const pct = span > 0 ? Math.max(0, Math.min(100, ((price - cfg.low) / span) * 100)) : 50;
      const hitLow = price <= cfg.low;
      const hitHigh = price >= cfg.high;
      const statusText = hitLow
        ? '<span class="pos">觸及深水接針線</span>'
        : hitHigh
        ? '<span class="warn">觸及右側止踏空線</span>'
        : `<span class="muted">走廊位置 ${pct.toFixed(1)}%</span>`;
      return `
        <div class="corridor-box">
          <div class="section-head">
            <span class="section-title">${esc(sym)} 戰術走廊 (${formatUsd(price, sym === 'BTC' ? 0 : 2)})</span>
            <span style="font-size:11px;font-weight:700;">${statusText}</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${pct.toFixed(1)}%"></div>
          </div>
          <div class="section-head" style="font-size:10.5px;color:var(--text-muted);">
            <span>◀ ${esc(cfg.lowLabel)}</span>
            <span>${esc(cfg.highLabel)} ▶</span>
          </div>
        </div>
      `;
    })
    .join('');

  const coinsHtml = coins
    .map((c) => {
      const isUp = c.change24h >= 0;
      const sign = isUp ? '+' : '';
      return `
        <div class="coin-card">
          <div class="coin-top">
            <span class="coin-sym">${esc(c.symbol)}</span>
            <span class="coin-group">${esc(c.group)}</span>
          </div>
          <div class="coin-price">${formatUsd(c.price, c.decimals)}</div>
          <div class="coin-chg ${isUp ? 'pos' : 'neg'}">${sign}${c.change24h.toFixed(2)}% (24h)</div>
        </div>
      `;
    })
    .join('');

  const ordersHtml = orders
    .map((o) => {
      const dist = o.distancePct !== null ? `${o.distancePct.toFixed(2)}%` : '-';
      const hit = o.distancePct !== null && o.distancePct >= 0;
      return `
        <div class="row-item">
          <div class="row-main">
            <div style="font-weight:700;font-size:12px;">${esc(o.label)}</div>
            <div class="row-sub">${esc(o.note)} · 數量 ${esc(o.qty)} ($${o.costUsd.toFixed(2)})</div>
          </div>
          <div class="row-right">
            <div style="font-weight:700;">$${o.limitPrice.toLocaleString('en-US')}</div>
            <div style="font-size:11px;" class="${hit ? 'pos' : 'muted'}">
              ${hit ? '已到價/可觸發' : `距現價 ${dist}`}
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  return `
    <div class="cws-panel">
      <div class="section-head">
        <span class="section-title">6 幣基準即時報價 (${esc(d.quotes?.liveMode || 'snapshot')})</span>
        <div class="cws-actions">
          <button class="btn btn-sm" data-action="toggle-gist-settings">
            ${d.savedConfig?.hasGistSync ? '✓ Gist 已綁定' : '⚙ 綁定 Gist'}
          </button>
          <label style="font-size:11px;display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
            <input type="checkbox" data-action="toggle-auto-quotes" ${state.autoRefreshQuotes ? 'checked' : ''} />
            15s 自動更新
          </label>
          <button class="btn btn-sm" data-action="refresh-quotes" ${state.busyQuotes ? 'disabled' : ''}>
            ${state.busyQuotes ? '更新中...' : '↻ 立即報價'}
          </button>
        </div>
      </div>

      ${gistSettingsPanel}

      <div class="coins-grid">${coinsHtml}</div>

      ${corridorHtml}

      ${cloudSyncCard}

      <div class="section-head" style="margin-top:6px;">
        <span class="section-title">深水限價掛單距現價 (${orders.length} 筆 · 可用現金 $${Number(d.cloudSync?.ok ? d.cloudSync.binanceCashUsd : d.portfolioBaseline?.binanceAvailableUsdt || 0).toLocaleString('en-US')})</span>
      </div>
      <div class="row-list">${ordersHtml}</div>
    </div>
  `;
}

function renderRadarTab(): string {
  const d = state.data;
  const radar = d.radar || {};
  const upcoming = radar.upcoming || {};
  const watchlist: any[] = radar.watchlist || [];
  const chains: any[] = radar.chains || [];
  const scan = radar.scan || {};
  const canOpenLinks = Boolean(app.getHostCapabilities()?.openLinks);

  const items = Array.isArray(scan.items) ? scan.items : [];
  const filtered = items.filter((it: any) => {
    if (state.onlyIncoming && it.direction !== 'IN') return false;
    if (state.hideSpam && it.isSpam) return false;
    return true;
  });

  const keyBadge = d.savedConfig?.hasMoralisKey
    ? '<span class="cws-badge live">Moralis Key 已設定</span>'
    : d.savedConfig?.hasBlockscoutKey
    ? '<span class="cws-badge live">Blockscout Key 已設定</span>'
    : '<span class="cws-badge warn">ETH 免 Key 模式</span>';

  const settingsPanel = state.showSettings
    ? `
      <form class="agent-card" data-form="save-keys">
        <div class="section-title">BSC / Base 鏈上 API Key（儲存於 D:/ 插件 .data 目錄）</div>
        <div class="form-row">
          <input class="input" type="password" name="moralisKey" placeholder="Moralis API Key（選填，留空則不覆蓋或按清除）" />
          <input class="input" type="password" name="blockscoutKey" placeholder="Blockscout API Key（選填）" />
        </div>
        <div class="cws-actions">
          <button class="btn btn-primary btn-sm" type="submit">儲存 Key</button>
          <button class="btn btn-sm" type="button" data-action="clear-keys">清除已存 Key</button>
          <button class="btn btn-sm" type="button" data-action="toggle-settings">關閉</button>
        </div>
      </form>
    `
    : '';

  const addAddrPanel = state.showAddAddr
    ? `
      <form class="agent-card" data-form="add-address">
        <div class="section-title">新增監控 EVM 地址</div>
        <div class="form-row">
          <input class="input" type="text" name="label" placeholder="備註名稱（例如：Alpha 新錢包）" />
          <input class="input mono" type="text" name="address" placeholder="0x 開頭 42 字元地址" required />
        </div>
        <div class="cws-actions">
          <button class="btn btn-primary btn-sm" type="submit">加入並掃描</button>
          <button class="btn btn-sm" type="button" data-action="toggle-add-addr">取消</button>
        </div>
      </form>
    `
    : '';

  const activeWatch = watchlist.find((w) => w.address.toLowerCase() === state.selectedAddress.toLowerCase()) || watchlist[0];

  let listHtml = '';
  if (state.busyRadar) {
    listHtml = '<div class="cws-loading">正在掃描鏈上 ERC-20 / BEP-20 轉帳紀錄與 DexScreener 報價...</div>';
  } else if (!scan.ok) {
    listHtml = `<div class="err-box">${esc(scan.error || '無法讀取鏈上數據')}</div>`;
  } else if (filtered.length === 0) {
    listHtml = '<div class="cws-loading">目前篩選條件下無有效轉帳紀錄（可試著取消「只看轉入」或「隱藏垃圾幣」）。</div>';
  } else {
    listHtml = `
      <div class="row-list">
        ${filtered
          .slice(0, 15)
          .map((tx: any) => {
            const isIn = tx.direction === 'IN';
            const txUrl = scan.explorerBase && tx.hash ? `${scan.explorerBase}/tx/${tx.hash}` : '';
            return `
              <div class="row-item">
                <div class="row-main">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <span class="cws-badge ${isIn ? 'live' : ''}">${esc(tx.direction)}</span>
                    <span style="font-weight:700;">${esc(tx.symbol)}</span>
                    <span class="row-sub">${esc(tx.name)}</span>
                  </div>
                  <div class="row-sub mono">
                    ${esc(formatUtc8(tx.timestamp))} · ${esc(tx.tokenAddress ? `${tx.tokenAddress.slice(0, 6)}...${tx.tokenAddress.slice(-4)}` : '')}
                    ${canOpenLinks && txUrl ? ` · <button class="link-btn" data-action="open-url" data-url="${esc(txUrl)}">瀏覽器查 Tx</button>` : ''}
                    ${canOpenLinks && tx.pairUrl ? ` · <button class="link-btn" data-action="open-url" data-url="${esc(tx.pairUrl)}">DexScreener</button>` : ''}
                  </div>
                </div>
                <div class="row-right">
                  <div style="font-weight:700;">${esc(formatTokenQty(tx.amount))}</div>
                  <div class="row-sub">${tx.usdValue !== null ? esc(formatUsd(tx.usdValue, 2)) : '未上池/無估值'}</div>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  return `
    <div class="cws-panel">
      <div class="section-head">
        <span class="section-title">幣安 Alpha 鏈上空投雷達</span>
        <div class="cws-actions">
          ${keyBadge}
          <button class="btn btn-sm" data-action="toggle-settings">API Key</button>
          <button class="btn btn-sm" data-action="toggle-add-addr">+ 地址</button>
          <button class="btn btn-primary btn-sm" data-action="scan-radar" ${state.busyRadar ? 'disabled' : ''}>
            ${state.busyRadar ? '掃描中...' : '↻ 掃描鏈上'}
          </button>
        </div>
      </div>

      ${settingsPanel}
      ${addAddrPanel}

      ${
        upcoming?.statusNote
          ? `<div class="note-box"><strong>官方預告檢核 (${esc(upcoming.checkedAt || '-')})：</strong>${esc(upcoming.statusNote)}</div>`
          : ''
      }

      <div class="form-row">
        <select class="select" data-action="change-chain" style="flex:0 1 135px;">
          ${chains
            .map(
              (c) => `<option value="${esc(c.id)}" ${c.id === state.selectedChain ? 'selected' : ''}>${esc(c.shortLabel)}</option>`
            )
            .join('')}
        </select>
        <select class="select" data-action="change-address">
          ${watchlist
            .map(
              (w) =>
                `<option value="${esc(w.address)}" ${
                  w.address.toLowerCase() === state.selectedAddress.toLowerCase() ? 'selected' : ''
                }>${esc(w.label)} (${esc(w.address.slice(0, 6))}...${esc(w.address.slice(-4))})</option>`
            )
            .join('')}
        </select>
      </div>

      ${
        activeWatch
          ? `<div class="row-sub" style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <span>${esc(activeWatch.note || '')}</span>
              ${
                activeWatch.isCustom
                  ? `<button class="link-btn" data-action="remove-address" data-address="${esc(activeWatch.address)}">移除自訂地址</button>`
                  : ''
              }
            </div>`
          : ''
      }

      <div class="section-head">
        <div class="cws-actions">
          <label style="font-size:11px;display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
            <input type="checkbox" data-action="toggle-only-in" ${state.onlyIncoming ? 'checked' : ''} /> 只看轉入 (IN)
          </label>
          <label style="font-size:11px;display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
            <input type="checkbox" data-action="toggle-hide-spam" ${state.hideSpam ? 'checked' : ''} /> 隱藏垃圾幣
          </label>
        </div>
        <span class="row-sub">${scan.provider ? esc(scan.provider) : ''}</span>
      </div>

      ${listHtml}
    </div>
  `;
}

function renderAgentsTab(): string {
  const rep = state.data?.agentReport || {};
  const dates: string[] = rep.dates || [];
  const archive = rep.archive;
  if (!archive) {
    return '<div class="cws-panel"><div class="cws-loading">找不到 4-Agent 存檔資料</div></div>';
  }
  const a4 = archive.agent4 || {};
  const agents = archive.agents || {};

  const scenariosHtml = (a4.scenarios || [])
    .map(
      (s: any) => `
      <div class="row-item">
        <div class="row-main">
          <div style="font-weight:700;font-size:12px;">${esc(s.name)}</div>
          <div class="row-sub">Trigger: ${esc(s.trigger)}</div>
          <div class="row-sub">Invalidation: ${esc(s.invalidation)}</div>
        </div>
        <div class="row-right" style="font-size:14px;font-weight:700;">${esc(s.prob)}%</div>
      </div>
    `
    )
    .join('');

  const macroHtml = (a4.macroDashboard || [])
    .map((m: any) => `<span class="pill">${esc(m.dim)}: <strong>${esc(m.status)}</strong></span>`)
    .join('');

  const cardsHtml = [
    { key: 'dove', icon: '🕊️', data: agents.dove },
    { key: 'hawk', icon: '🦅', data: agents.hawk },
    { key: 'neutral', icon: '⚖️', data: agents.neutral },
  ]
    .map(({ icon, data }) => {
      if (!data) return '';
      return `
        <div class="agent-card">
          <div class="section-head">
            <span class="section-title">${icon} ${esc(data.stance)}</span>
            <span class="cws-badge">${esc(data.confidence)}</span>
          </div>
          <div style="font-size:12px;">${esc(data.coreView)}</div>
          <div class="row-sub">失效條件：${esc(data.invalidation)}</div>
        </div>
      `;
    })
    .join('');

  return `
    <div class="cws-panel">
      <div class="section-head">
        <span class="section-title">4-Agent 總經智庫簡報</span>
        <div class="cws-actions">
          <select class="select" data-action="change-date" style="flex:0 1 130px;">
            ${dates
              .map((dt) => `<option value="${esc(dt)}" ${dt === rep.selectedDate ? 'selected' : ''}>${esc(dt)}</option>`)
              .join('')}
          </select>
        </div>
      </div>

      ${state.busyAgent ? '<div class="cws-loading">讀取存檔中...</div>' : ''}

      <div class="note-box">
        <div style="font-weight:700;color:var(--text-main);margin-bottom:4px;">${esc(archive.headline)}</div>
        <div>${esc(a4.conclusion)}</div>
      </div>

      <div class="pill-row">${macroHtml}</div>

      <div class="section-title">情境權重</div>
      <div class="row-list">${scenariosHtml}</div>

      <div class="section-title">三方獨立報告</div>
      <div class="row-list">${cardsHtml}</div>

      <div class="agent-card" style="border-color:var(--accent);">
        <div class="section-title">Final Conclusion</div>
        <div style="font-size:12px;">${esc(a4.finalConclusion)}</div>
      </div>
    </div>
  `;
}

function renderNewsTab(): string {
  const news = state.data?.news || {};
  const liveItems: any[] = news.liveItems || [];
  const curatedItems: any[] = news.curatedItems || [];
  const canOpenLinks = Boolean(app.getHostCapabilities()?.openLinks);

  const liveHtml =
    liveItems.length > 0
      ? liveItems
          .map(
            (n) => `
          <div class="row-item">
            <div class="row-main">
              <div style="font-weight:700;font-size:12px;">
                ${
                  canOpenLinks && n.url
                    ? `<button class="link-btn" style="font-size:12px;text-align:left;font-weight:700;" data-action="open-url" data-url="${esc(n.url)}">${esc(n.title)}</button>`
                    : esc(n.title)
                }
              </div>
              <div class="row-sub">${esc(n.source)} · ${esc(formatUtc8(n.publishedAt))}</div>
            </div>
          </div>
        `
          )
          .join('')
      : '<div class="cws-loading">目前無即時快訊（已顯示下方中文精選）</div>';

  const curatedHtml = curatedItems
    .map(
      (c) => `
      <div class="agent-card">
        <div class="section-head">
          <span class="section-title">${esc(c.categoryLabel || '')} · ${esc(c.source || '')}</span>
          <span class="cws-badge">${esc(c.sentiment || '')}</span>
        </div>
        <div style="font-weight:700;font-size:12px;">${esc(c.title)}</div>
        <div class="row-sub">傳導：${esc(c.transmission)}</div>
      </div>
    `
    )
    .join('');

  return `
    <div class="cws-panel">
      <div class="section-head">
        <span class="section-title">每小時即時快訊 (${esc(news.liveMode || 'snapshot-only')})</span>
        <div class="cws-actions">
          <label style="font-size:11px;display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
            <input type="checkbox" data-action="toggle-auto-news" ${state.autoRefreshNews ? 'checked' : ''} />
            60m 自動更新
          </label>
          <button class="btn btn-primary btn-sm" data-action="refresh-news" ${state.busyNews ? 'disabled' : ''}>
            ${state.busyNews ? '抓取中...' : '↻ 立即抓快訊'}
          </button>
        </div>
      </div>

      <div class="row-sub">最近同步：${news.fetchedAt ? esc(formatUtc8(news.fetchedAt)) : '-'} (UTC+8)</div>
      <div class="row-list">${liveHtml}</div>

      <div class="section-title">中文戰情精選與掛單傳導</div>
      <div class="row-list">${curatedHtml}</div>
    </div>
  `;
}

function render() {
  const root = document.getElementById('app');
  if (!root) return;

  if (state.loading) {
    root.innerHTML = `<div class="cws-loading">正在載入 Crypto Wealth Studio × Alpha123 側邊欄數據...</div>`;
    return;
  }

  if (state.error) {
    root.innerHTML = `<div class="err-box">${esc(state.error)}</div>`;
    return;
  }

  const d = state.data;
  if (!d) {
    root.innerHTML = `<div class="cws-loading">等待工具資料...</div>`;
    return;
  }

  const caps = app.getHostCapabilities();
  const canMessage = Boolean(caps?.message);
  const canUpdateCtx = Boolean(caps?.updateModelContext);
  const meta = d.meta || {};
  const liveLabel =
    d.quotes?.liveMode === 'binance-rest'
      ? 'LIVE BINANCE'
      : d.quotes?.liveMode === 'okx-rest'
      ? 'LIVE OKX'
      : 'SNAPSHOT';

  const tabBody =
    state.activeTab === 'quotes'
      ? renderQuotesTab()
      : state.activeTab === 'radar'
      ? renderRadarTab()
      : state.activeTab === 'agents'
      ? renderAgentsTab()
      : renderNewsTab();

  const tabLabels: Record<TabId, string> = {
    quotes: '同步報價',
    radar: '同步雷達',
    agents: '同步 4-Agent',
    news: '同步快訊',
  };

  root.innerHTML = `
    <div class="cws-header">
      <div class="cws-title-row">
        <div class="cws-title">
          <span>Crypto Wealth Studio × Alpha123</span>
          <span class="cws-badge live">${esc(liveLabel)}</span>
        </div>
        <button class="btn btn-sm" data-action="open-snapshot" title="在編輯器開啟 marketSnapshot.js">
          開啟 Snapshot
        </button>
      </div>
      <div class="cws-meta-line">
        戰情基準 ${esc(meta.baselineDate || '-')} ｜ 數據同步 ${esc(meta.updatedAt || '-')} ｜ 熊市第 ${esc(meta.bearMarketDay ?? '-')} 天
      </div>
      <div class="cws-actions">
        ${
          canMessage
            ? `<button class="btn btn-primary btn-sm" data-action="sync-all" ${state.busySync ? 'disabled' : ''}>
                 ↗ 一鍵全同步到對話
               </button>
               <button class="btn btn-sm" data-action="sync-tab" ${state.busySync ? 'disabled' : ''}>
                 ${esc(tabLabels[state.activeTab])}
               </button>`
            : ''
        }
        ${
          canUpdateCtx
            ? `<button class="btn btn-sm" data-action="attach-ctx" ${state.busySync ? 'disabled' : ''}>
                 ＋ 附加 Context
               </button>`
            : ''
        }
        <button class="btn btn-sm" data-action="copy-brief">複製戰報</button>
        ${state.toast ? `<span class="toast">${esc(state.toast)}</span>` : ''}
      </div>
    </div>

    <div class="cws-tabs">
      <button class="tab-btn ${state.activeTab === 'quotes' ? 'active' : ''}" data-action="tab" data-tab="quotes">
        6 幣報價
      </button>
      <button class="tab-btn ${state.activeTab === 'radar' ? 'active' : ''}" data-action="tab" data-tab="radar">
        空投雷達
      </button>
      <button class="tab-btn ${state.activeTab === 'agents' ? 'active' : ''}" data-action="tab" data-tab="agents">
        4-Agent
      </button>
      <button class="tab-btn ${state.activeTab === 'news' ? 'active' : ''}" data-action="tab" data-tab="news">
        即時快訊
      </button>
    </div>

    ${tabBody}
  `;
}

function hydrateFromToolResult(payload: any) {
  if (!payload || typeof payload !== 'object') return;
  state.loading = false;
  state.error = '';
  state.data = payload;
  if (
    payload.initialTab === 'quotes' ||
    payload.initialTab === 'radar' ||
    payload.initialTab === 'agents' ||
    payload.initialTab === 'news'
  ) {
    state.activeTab = payload.initialTab;
  }
  if (payload.radar?.scan?.chain) {
    state.selectedChain = payload.radar.scan.chain;
  }
  if (payload.radar?.scan?.address) {
    state.selectedAddress = payload.radar.scan.address;
  } else if (payload.radar?.watchlist?.[0]?.address) {
    state.selectedAddress = payload.radar.watchlist[0].address;
  }
  if (payload.agentReport?.selectedDate) {
    state.selectedDate = payload.agentReport.selectedDate;
  }
  syncQuoteTimer();
  syncNewsTimer();
  render();
}

document.addEventListener('click', (evt) => {
  const target = (evt.target as HTMLElement)?.closest<HTMLElement>('[data-action]');
  if (!target) return;
  const action = target.dataset.action;

  if (action === 'tab') {
    const t = target.dataset.tab as TabId;
    if (t) {
      state.activeTab = t;
      render();
    }
  } else if (action === 'refresh-quotes') {
    handleRefreshQuotes(false);
  } else if (action === 'refresh-news') {
    handleRefreshNews(true, false);
  } else if (action === 'scan-radar') {
    handleScanRadar();
  } else if (action === 'sync-all') {
    syncToChat('all', 'message');
  } else if (action === 'sync-tab') {
    syncToChat(state.activeTab, 'message');
  } else if (action === 'attach-ctx') {
    syncToChat(state.activeTab, 'context');
  } else if (action === 'copy-brief') {
    syncToChat(state.activeTab, 'copy');
  } else if (action === 'open-snapshot') {
    handleOpenSnapshotFile();
  } else if (action === 'toggle-settings') {
    state.showSettings = !state.showSettings;
    render();
  } else if (action === 'toggle-gist-settings') {
    state.showGistSettings = !state.showGistSettings;
    render();
  } else if (action === 'clear-gist') {
    handleSaveSettings({ gistToken: '', gistId: '' }).then((ok) => {
      if (ok) {
        state.showGistSettings = false;
        handleRefreshQuotes(true);
      }
    });
  } else if (action === 'toggle-add-addr') {
    state.showAddAddr = !state.showAddAddr;
    render();
  } else if (action === 'clear-keys') {
    handleSaveSettings({ moralisKey: '', blockscoutKey: '' }).then((ok) => {
      if (ok) handleScanRadar();
    });
  } else if (action === 'remove-address') {
    const addr = target.dataset.address || '';
    if (addr) {
      handleSaveSettings({ removeAddress: addr }).then((ok) => {
        if (ok) {
          state.selectedAddress = state.data?.radar?.watchlist?.[0]?.address || '';
          handleScanRadar();
        }
      });
    }
  } else if (action === 'open-url') {
    const url = target.dataset.url;
    if (url) {
      app.openLink({ url }).catch(() => showToast('開啟連結失敗'));
    }
  }
});

document.addEventListener('change', (evt) => {
  const el = evt.target as HTMLInputElement | HTMLSelectElement;
  const action = el?.dataset?.action;
  if (!action) return;

  if (action === 'toggle-auto-quotes') {
    state.autoRefreshQuotes = (el as HTMLInputElement).checked;
    syncQuoteTimer();
  } else if (action === 'toggle-auto-news') {
    state.autoRefreshNews = (el as HTMLInputElement).checked;
    syncNewsTimer();
  } else if (action === 'change-chain') {
    state.selectedChain = el.value as 'eth' | 'bsc' | 'base';
    handleScanRadar();
  } else if (action === 'change-address') {
    state.selectedAddress = el.value;
    handleScanRadar();
  } else if (action === 'toggle-only-in') {
    state.onlyIncoming = (el as HTMLInputElement).checked;
    render();
  } else if (action === 'toggle-hide-spam') {
    state.hideSpam = (el as HTMLInputElement).checked;
    render();
  } else if (action === 'change-date') {
    handleLoadAgentDate(el.value);
  }
});

document.addEventListener('submit', async (evt) => {
  const form = evt.target as HTMLFormElement;
  const kind = form?.dataset?.form;
  if (!kind) return;
  evt.preventDefault();

  const fd = new FormData(form);
  if (kind === 'save-keys') {
    const moralisKey = String(fd.get('moralisKey') || '').trim();
    const blockscoutKey = String(fd.get('blockscoutKey') || '').trim();
    const payload: Record<string, unknown> = {};
    if (moralisKey) payload.moralisKey = moralisKey;
    if (blockscoutKey) payload.blockscoutKey = blockscoutKey;
    if (Object.keys(payload).length === 0) {
      showToast('請輸入至少一組 Key');
      return;
    }
    const ok = await handleSaveSettings(payload);
    if (ok) {
      state.showSettings = false;
      await handleScanRadar();
    }
  } else if (kind === 'save-gist') {
    const gistToken = String(fd.get('gistToken') || '').trim();
    const gistId = String(fd.get('gistId') || '').trim();
    if (!gistToken || !gistId) {
      showToast('請同時填入 GitHub Token 與 Gist ID');
      return;
    }
    const ok = await handleSaveSettings({ gistToken, gistId });
    if (ok) {
      state.showGistSettings = false;
      await handleRefreshQuotes(true);
    }
  } else if (kind === 'add-address') {
    const label = String(fd.get('label') || '').trim();
    const address = String(fd.get('address') || '').trim();
    const ok = await handleSaveSettings({ addAddress: { label, address } });
    if (ok) {
      state.selectedAddress = address;
      state.showAddAddr = false;
      await handleScanRadar();
    }
  }
});

// Register all lifecycle handlers BEFORE app.connect()
app.ontoolinput = (params) => {
  const args = params?.arguments as any;
  if (args?.tab === 'quotes' || args?.tab === 'radar' || args?.tab === 'agents' || args?.tab === 'news') {
    state.activeTab = args.tab;
  }
  if (!state.data) {
    state.loading = true;
    render();
  }
};

app.ontoolresult = (result) => {
  if (result?.isError) {
    state.loading = false;
    const msg = result.content?.[0] && 'text' in result.content[0] ? result.content[0].text : '工具執行失敗';
    state.error = String(msg);
    render();
    return;
  }
  if (result?.structuredContent) {
    hydrateFromToolResult(result.structuredContent);
  }
};

app.ontoolcancelled = (params) => {
  if (state.loading) {
    state.loading = false;
    state.error = `工具已取消 (${params?.reason || 'cancelled'})`;
    render();
  }
};

app.onhostcontextchanged = (ctx) => {
  applyTheme(ctx);
};

async function init() {
  render();
  try {
    await app.connect();
    applyTheme(app.getHostContext());

    // Fallback bootstrap if opened without an active tool result yet
    if (!state.data && app.getHostCapabilities()?.serverTools) {
      const res = await app.callServerTool({
        name: 'open_studio_pane',
        arguments: {},
      });
      if (!res.isError && res.structuredContent) {
        hydrateFromToolResult(res.structuredContent);
      }
    }
  } catch (err: any) {
    state.loading = false;
    state.error = `MCP App 連線失敗：${err?.message || String(err)}`;
    render();
  }
}

init();
