import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Check,
  CheckCircle2,
  ClipboardCopy,
  History,
  ListChecks,
  Scale,
  SlidersHorizontal,
} from 'lucide-react';
import {
  FOUR_AGENT_ARCHIVES,
  MACRO_CHECKLIST_10,
  SCENARIO_SIMULATOR_PRESETS,
} from '../data/marketSnapshot';

const INLINE_ARCHIVE_DATES = Object.keys(FOUR_AGENT_ARCHIVES).sort((a, b) => b.localeCompare(a));

function buildMarkdownReport(archive) {
  const { date, headline, agent4, agents } = archive;
  const lines = [
    `# 每日總經 4-Agent 戰情簡報 (${date})`,
    `> ${headline}`,
    '',
    `## 1. 今日結論`,
    agent4.conclusion,
    '',
    `## 2. 三方一句話觀點`,
    `- 🕊️ Dove：${agent4.oneLiners.dove}`,
    `- 🦅 Hawk：${agent4.oneLiners.hawk}`,
    `- ⚖️ Neutral：${agent4.oneLiners.neutral}`,
    '',
    `## 3. 最大分歧`,
    agent4.biggestDivergence,
    '',
    `## 4. 6 維度 Macro Dashboard`,
    ...agent4.macroDashboard.map((d) => `- **${d.dim}**：${d.status}`),
    '',
    `## 5. 總經情境權重 (合計 100%)`,
    ...agent4.scenarios.map(
      (s) => `- **${s.name} (${s.prob}%)**｜Trigger: ${s.trigger}｜Invalidation: ${s.invalidation}`
    ),
    '',
    `## 6. 7 大市場短中期影響`,
    ...agent4.marketImpacts7.map((m) => `- **${m.asset}**：短期 ${m.shortTerm} ／ 中期 ${m.midTerm}`),
    '',
    `## 7. What Changed Since Yesterday`,
    agent4.whatChanged,
    '',
    `## 8. 未來關鍵事件鴿鷹分叉`,
    ...agent4.eventForks.map(
      (f) => `- **${f.event}**｜🕊️ 鴿：${f.dovishPath} ｜ 🦅 鷹：${f.hawkishPath}`
    ),
    '',
    `## 9. Final Conclusion`,
    agent4.finalConclusion,
    '',
    `---`,
    `### 三方獨立報告摘要`,
    `- **Dove (${agents.dove.confidence})**：${agents.dove.coreView}`,
    `- **Hawk (${agents.hawk.confidence})**：${agents.hawk.coreView}`,
    `- **Neutral (${agents.neutral.confidence})**：${agents.neutral.coreView}`,
  ];
  return lines.join('\n');
}

export default function MultiAgentTab() {
  const [selectedDate, setSelectedDate] = useState(INLINE_ARCHIVE_DATES[0]);
  const [simKey, setSimKey] = useState('base');
  const [copiedMd, setCopiedMd] = useState(false);
  const [archiveIndex, setArchiveIndex] = useState([]);
  const [loadedArchives, setLoadedArchives] = useState({});
  const [loadingArchive, setLoadingArchive] = useState(false);
  const [archiveError, setArchiveError] = useState('');
  const fetchedMonthsRef = useRef(new Set());
  const loadedArchivesRef = useRef(loadedArchives);
  loadedArchivesRef.current = loadedArchives;

  useEffect(() => {
    let cancelled = false;
    fetch('/archives/index.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && Array.isArray(json?.dates)) {
          setArchiveIndex(json.dates);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const allArchiveDates = useMemo(() => {
    const set = new Set([...INLINE_ARCHIVE_DATES, ...archiveIndex.map((d) => d.date).filter(Boolean)]);
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [archiveIndex]);

  useEffect(() => {
    if (!selectedDate || FOUR_AGENT_ARCHIVES[selectedDate] || loadedArchivesRef.current[selectedDate]) {
      setArchiveError('');
      setLoadingArchive(false);
      return;
    }
    const month = selectedDate.slice(0, 7);
    if (fetchedMonthsRef.current.has(month)) {
      setLoadingArchive(false);
      setArchiveError(`找不到 ${selectedDate} 的歷史歸檔（${month}.json 中無該筆資料或載入失敗）。`);
      return;
    }
    fetchedMonthsRef.current.add(month);
    let cancelled = false;
    setArchiveError('');
    setLoadingArchive(true);
    fetch(`/archives/${month}.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled) return;
        if (json && typeof json === 'object' && !Array.isArray(json)) {
          setLoadedArchives((prev) => ({ ...prev, ...json }));
          if (!json[selectedDate]) {
            setArchiveError(`找不到 ${selectedDate} 的歷史歸檔，暫時顯示 ${INLINE_ARCHIVE_DATES[0]} 基準報告。`);
          }
        } else {
          setArchiveError(`無法載入 ${month} 歷史歸檔（離線或檔案不存在），暫時顯示 ${INLINE_ARCHIVE_DATES[0]} 基準報告。`);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setArchiveError(`無法載入 ${month} 歷史歸檔（網路異常），暫時顯示 ${INLINE_ARCHIVE_DATES[0]} 基準報告。`);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingArchive(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedDate]);

  const isMissingSelected = Boolean(
    selectedDate && !FOUR_AGENT_ARCHIVES[selectedDate] && !loadedArchives[selectedDate]
  );
  const archive =
    FOUR_AGENT_ARCHIVES[selectedDate] ||
    loadedArchives[selectedDate] ||
    FOUR_AGENT_ARCHIVES[INLINE_ARCHIVE_DATES[0]];
  const sim = SCENARIO_SIMULATOR_PRESETS[simKey];

  const scenarioProbSum = useMemo(
    () => archive.agent4.scenarios.reduce((acc, s) => acc + s.prob, 0),
    [archive]
  );

  const handleCopyMarkdown = () => {
    const md = buildMarkdownReport(archive);
    navigator.clipboard?.writeText(md)?.catch(() => {});
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 1800);
  };

  const agentCards = [
    { key: 'dove', icon: '🕊️', accent: 'var(--positive)', data: archive.agents.dove },
    { key: 'hawk', icon: '🦅', accent: 'var(--negative)', data: archive.agents.hawk },
    { key: 'neutral', icon: '⚖️', accent: 'var(--info)', data: archive.agents.neutral },
  ];

  return (
    <div className="space-y-5">
      {/* Section 1: Interactive Dove-Hawk Balance x Scenario Stress Simulator */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              互動式「🕊️ 鴿鷹能量天平 × 事件情境壓力模擬器」
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              嚴格遵守 Evidence First 原則（未取得數據標記 Insufficient Data）；一鍵模擬 PCE / FOMC 三種結果對 4 筆深水掛單的影響
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {Object.values(SCENARIO_SIMULATOR_PRESETS).map((preset) => (
              <button
                key={preset.key}
                type="button"
                onClick={() => setSimKey(preset.key)}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold transition"
                style={
                  simKey === preset.key
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                    : { backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }
                }
              >
                {preset.label.split(' ')[0]} {preset.label.split(' ')[1]}
              </button>
            ))}
          </div>
        </div>

        {/* Weight Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-num font-semibold">
            <span style={{ color: 'var(--positive)' }}>🕊️ 鴿派能量 {sim.doveWeight}%</span>
            <span style={{ color: 'var(--info)' }}>⚖️ 中立觀望 {sim.neutralWeight}%</span>
            <span style={{ color: 'var(--negative)' }}>🦅 鷹派能量 {sim.hawkWeight}%</span>
          </div>
          <div className="h-3.5 rounded-full overflow-hidden flex" style={{ backgroundColor: 'var(--bg-input)' }}>
            <div style={{ width: `${sim.doveWeight}%`, backgroundColor: 'var(--positive)' }} className="transition-all duration-300" />
            <div style={{ width: `${sim.neutralWeight}%`, backgroundColor: 'var(--info)' }} className="transition-all duration-300" />
            <div style={{ width: `${sim.hawkWeight}%`, backgroundColor: 'var(--negative)' }} className="transition-all duration-300" />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="cws-card rounded-xl p-3 space-y-1">
            <div style={{ color: 'var(--text-muted)' }}>模擬觸及區間</div>
            <div className="font-num font-bold text-sm">BTC: {sim.btcTargetZone}</div>
            <div className="font-num font-bold text-sm">ETH: {sim.ethTargetZone}</div>
          </div>
          <div className="cws-card rounded-xl p-3 space-y-1 md:col-span-2">
            <div className="font-semibold" style={{ color: 'var(--accent)' }}>
              對 4 筆深水掛單實戰劇本（{sim.label}）
            </div>
            <p className="leading-relaxed" style={{ color: 'var(--text-primary)' }}>
              {sim.orderAction}
            </p>
            <p className="text-[11px]" style={{ color: 'var(--warning)' }}>
              風控提醒：{sim.riskNote}
            </p>
          </div>
        </div>
      </div>

      {/* Section 2: Agent 4 Synthesis (9 Chapters) + Archive Switcher + Markdown Copy */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <div>
            <h2 className="text-base sm:text-lg font-bold flex items-center gap-2">
              <Brain className="w-5 h-5" style={{ color: 'var(--accent)' }} />
              Agent 4（Macro Synthesis Agent）總經綜合報告
            </h2>
            <p className="text-xs mt-1 font-medium" style={{ color: 'var(--text-secondary)' }}>
              {archive.headline}
            </p>
            {isMissingSelected && !loadingArchive && archiveError && (
              <p className="text-xs mt-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400">
                ⚠️ {archiveError}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1.5 cws-elevated rounded-xl px-2.5 py-1.5 text-xs">
              <History className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              <span>存檔日期：</span>
              {allArchiveDates.slice(0, 3).map((dt) => (
                <button
                  key={dt}
                  type="button"
                  onClick={() => setSelectedDate(dt)}
                  className="px-2 py-0.5 rounded-lg font-num font-semibold transition"
                  style={
                    selectedDate === dt
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-contrast)' }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  {dt}
                </button>
              ))}
              {allArchiveDates.length > 3 && (
                <select
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="cws-input rounded-lg px-2 py-0.5 font-num font-semibold text-xs"
                  aria-label="選擇歷史存檔日期"
                >
                  {allArchiveDates.map((dt) => (
                    <option key={dt} value={dt}>
                      {dt} {FOUR_AGENT_ARCHIVES[dt] ? '' : '(歷史歸檔)'}
                    </option>
                  ))}
                </select>
              )}
              {loadingArchive && (
                <span className="text-[11px]" style={{ color: 'var(--accent)' }}>
                  載入中...
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={handleCopyMarkdown}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition"
              style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-card)' }}
            >
              {copiedMd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
              <span>{copiedMd ? '已複製 Markdown' : '複製 Markdown 簡報'}</span>
            </button>
          </div>
        </div>

        {/* 1. Conclusion & 3. Biggest Divergence */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-7 cws-card rounded-xl p-4 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              1. 今日結論 (Executive Summary)
            </div>
            <p className="text-xs sm:text-sm leading-relaxed">{archive.agent4.conclusion}</p>
          </div>
          <div className="lg:col-span-5 cws-card rounded-xl p-4 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--warning)' }}>
              3. 三方最大分歧 (Key Divergence)
            </div>
            <p className="text-xs sm:text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {archive.agent4.biggestDivergence}
            </p>
          </div>
        </div>

        {/* 2. Three-way One-liners */}
        <div className="cws-card rounded-xl p-4 space-y-2.5">
          <div className="text-xs font-bold" style={{ color: 'var(--accent)' }}>
            2. 三方一句話觀點
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
            <div className="cws-elevated rounded-lg p-3">
              <span className="font-bold" style={{ color: 'var(--positive)' }}>🕊️ Dove：</span>
              <span>{archive.agent4.oneLiners.dove}</span>
            </div>
            <div className="cws-elevated rounded-lg p-3">
              <span className="font-bold" style={{ color: 'var(--negative)' }}>🦅 Hawk：</span>
              <span>{archive.agent4.oneLiners.hawk}</span>
            </div>
            <div className="cws-elevated rounded-lg p-3">
              <span className="font-bold" style={{ color: 'var(--info)' }}>⚖️ Neutral：</span>
              <span>{archive.agent4.oneLiners.neutral}</span>
            </div>
          </div>
        </div>

        {/* 4. 6-Dimension Macro Dashboard */}
        <div className="cws-card rounded-xl p-4 space-y-2.5">
          <div className="text-xs font-bold" style={{ color: 'var(--accent)' }}>
            4. 6 維度 Macro Dashboard
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {archive.agent4.macroDashboard.map((item, idx) => (
              <div key={idx} className="cws-elevated rounded-lg p-2.5 space-y-1">
                <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  {item.dim}
                </div>
                <div
                  className="text-xs font-bold"
                  style={{
                    color:
                      item.bias === 'dove'
                        ? 'var(--positive)'
                        : item.bias === 'hawk'
                        ? 'var(--negative)'
                        : 'var(--info)',
                  }}
                >
                  {item.status}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 5. Scenario Weights (Sum = 100%) */}
        <div className="cws-card rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold" style={{ color: 'var(--accent)' }}>
              5. 總經情境權重與 Trigger / Invalidation
            </span>
            <span className="font-num font-semibold" style={{ color: 'var(--positive)' }}>
              權重總和：{scenarioProbSum}%
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {archive.agent4.scenarios.map((s, idx) => (
              <div key={idx} className="cws-elevated rounded-xl p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">{s.name}</span>
                  <span className="font-num px-2 py-0.5 rounded-full font-bold" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                    {s.prob}%
                  </span>
                </div>
                <div>
                  <span className="font-semibold" style={{ color: 'var(--positive)' }}>Trigger：</span>
                  <span style={{ color: 'var(--text-secondary)' }}>{s.trigger}</span>
                </div>
                <div>
                  <span className="font-semibold" style={{ color: 'var(--negative)' }}>Invalidation：</span>
                  <span style={{ color: 'var(--text-secondary)' }}>{s.invalidation}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 6. 7 Major Markets Impact & 7. What Changed + 8. Event Forks + 9. Final Conclusion */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-6 cws-card rounded-xl p-4 space-y-2.5">
            <div className="text-xs font-bold" style={{ color: 'var(--accent)' }}>
              6. 7 大市場短中期影響矩陣
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th className="py-1.5 text-left">市場資產</th>
                    <th className="py-1.5 text-left">短期 (1-2週)</th>
                    <th className="py-1.5 text-left">中期 (1-3月)</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {archive.agent4.marketImpacts7.map((m, idx) => (
                    <tr key={idx}>
                      <td className="py-1.5 font-semibold">{m.asset}</td>
                      <td className="py-1.5" style={{ color: 'var(--text-secondary)' }}>{m.shortTerm}</td>
                      <td className="py-1.5" style={{ color: 'var(--text-secondary)' }}>{m.midTerm}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-3">
            <div className="cws-card rounded-xl p-4 space-y-1.5">
              <div className="text-xs font-bold" style={{ color: 'var(--accent)' }}>
                7. What Changed Since Yesterday
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {archive.agent4.whatChanged}
              </p>
            </div>
            <div className="cws-card rounded-xl p-4 space-y-2">
              <div className="text-xs font-bold" style={{ color: 'var(--accent)' }}>
                8. 未來關鍵事件鴿鷹分叉
              </div>
              {archive.agent4.eventForks.map((f, idx) => (
                <div key={idx} className="cws-elevated rounded-lg p-2.5 text-xs space-y-1">
                  <div className="font-bold">{f.event}</div>
                  <div style={{ color: 'var(--positive)' }}>🕊️ 鴿：{f.dovishPath}</div>
                  <div style={{ color: 'var(--negative)' }}>🦅 鷹：{f.hawkishPath}</div>
                </div>
              ))}
            </div>
            <div className="cws-card rounded-xl p-4 space-y-1.5" style={{ borderColor: 'var(--accent)' }}>
              <div className="text-xs font-bold" style={{ color: 'var(--accent)' }}>
                9. Final Conclusion（終局戰術指導）
              </div>
              <p className="text-xs sm:text-sm font-semibold leading-relaxed">
                {archive.agent4.finalConclusion}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Section 3: Dove / Hawk / Neutral 3-Column Independent Reports */}
      <div className="space-y-2.5">
        <h2 className="text-base font-bold flex items-center gap-2 px-1">
          <Scale className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          三方獨立智庫報告（Dove / Hawk / Neutral）
        </h2>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {agentCards.map(({ key, icon, accent, data }) => (
            <div key={key} className="cws-panel rounded-2xl p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <span className="text-sm font-bold">
                  {icon} {data.stance}
                </span>
                <span className="font-num font-bold px-2 py-0.5 rounded-full" style={{ backgroundColor: 'var(--bg-elevated)', color: accent }}>
                  Confidence: {data.confidence}
                </span>
              </div>

              <div>
                <div className="font-semibold mb-1" style={{ color: accent }}>核心觀點</div>
                <p className="leading-relaxed">{data.coreView}</p>
              </div>

              <div>
                <div className="font-semibold mb-1" style={{ color: 'var(--positive)' }}>支持證據</div>
                <ul className="list-disc pl-4 space-y-1" style={{ color: 'var(--text-secondary)' }}>
                  {data.supportingEvidence.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>

              <div>
                <div className="font-semibold mb-1" style={{ color: 'var(--warning)' }}>反對 / 缺口證據 (Evidence First)</div>
                <ul className="list-disc pl-4 space-y-1" style={{ color: 'var(--text-secondary)' }}>
                  {data.counterEvidence.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>

              <div>
                <div className="font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>央行政策影響</div>
                <p style={{ color: 'var(--text-secondary)' }}>{data.centralBankImpact}</p>
              </div>

              <div className="cws-elevated rounded-xl p-2.5 space-y-1">
                <div className="font-semibold mb-1">5 大資產影響</div>
                <div>• 股市：{data.assetImpacts5.equities}</div>
                <div>• 債市：{data.assetImpacts5.bonds}</div>
                <div>• 美元：{data.assetImpacts5.usd}</div>
                <div>• 黃金：{data.assetImpacts5.gold}</div>
                <div>• 加密：{data.assetImpacts5.crypto}</div>
              </div>

              <div className="pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                <span className="font-semibold" style={{ color: 'var(--negative)' }}>判斷失效條件：</span>
                <span style={{ color: 'var(--text-secondary)' }}>{data.invalidation}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Section 4: 10-Item Data Priority Checklist */}
      <div className="cws-panel rounded-2xl p-4 sm:p-5 space-y-3">
        <h2 className="text-base font-bold flex items-center gap-2">
          <ListChecks className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          10 項宏觀數據優先序檢核表（Evidence Priority Checklist）
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {MACRO_CHECKLIST_10.map((row) => {
            const isWarn = /insufficient|待|休市|缺|未|部分|暫/i.test(String(row.status || ''));
            return (
              <div key={row.id} className="cws-card rounded-xl p-3 flex items-start gap-2.5 text-xs">
                {isWarn ? (
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--warning)' }} />
                ) : (
                  <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--positive)' }} />
                )}
                <div className="flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">
                      #{row.id} {row.metric}
                    </span>
                    <span
                      className={`font-num text-[10px] px-1.5 py-0.5 rounded ${
                        isWarn ? 'bg-amber-500/15 text-amber-300' : 'bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      {row.status}
                    </span>
                  </div>
                  <p style={{ color: 'var(--text-secondary)' }}>{row.value}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
