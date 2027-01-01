import { useEffect, useState } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend,
  LineChart, Line, CartesianGrid,
} from 'recharts'
import { getInsights } from '../../lib/api'
import type { Patterns } from '../../types'
import { TrendingUp, Target, Zap, Clock, XCircle } from 'lucide-react'

const COLORS = ['#7f77dd', '#1d9e75', '#ef9f27', '#e24b4a', '#378add', '#d85a30']

// Status history color per status
const STATUS_HISTORY_COLORS: Record<string, string> = {
  applied:   '#378add',
  screened:  '#7f77dd',
  interview: '#ef9f27',
  offer:     '#1d9e75',
  rejected:  '#e24b4a',
}

// v3.4: funnel stages and the status donut used COLORS[i] (colour by position), which made
// Offer red and Applied purple in the funnel and Applied red in the donut. They now use the
// same status colours as the history chart above.
const STATUS_COLOR: Record<string, string> = { ...STATUS_HISTORY_COLORS, withdrawn: '#9ca3af' }

const card = 'bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-xl'

// v3.3.0: below this many responses a median is noise, so show a placeholder
const MIN_TIMING_SAMPLE = 3

// ── Custom funnel bar label showing conversion % ───────────────────────────

function FunnelLabel({ x, y, width, height, value }: any) {
  if (!value || value === 0) return null
  return (
    <text
      x={x + width / 2}
      y={y + height / 2}
      fill="white"
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={11}
      fontWeight={500}
    >
      {value}
    </text>
  )
}

export default function AnalyticsDashboard() {
  const [patterns, setPatterns] = useState<Patterns | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    getInsights().then(setPatterns).catch(console.error).finally(() => setLoading(false))
  }, [])

  if (loading) return (
    <div className="p-4 lg:p-6 space-y-6">
      <div>
        <div className="h-5 bg-gray-100 dark:bg-gray-800 rounded w-24 animate-pulse mb-1.5" />
        <div className="h-3.5 bg-gray-100 dark:bg-gray-800 rounded w-48 animate-pulse" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[...Array(4)].map((_, i) => (
          <div key={i} className={`${card} p-4 animate-pulse`}>
            <div className="h-4 w-4 bg-gray-100 dark:bg-gray-800 rounded mb-2" />
            <div className="h-7 bg-gray-100 dark:bg-gray-800 rounded w-12 mb-1.5" />
            <div className="h-3 bg-gray-100 dark:bg-gray-800 rounded w-20" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {[...Array(6)].map((_, i) => (
          <div key={i} className={`${card} p-5 animate-pulse`}>
            <div className="h-4 bg-gray-100 dark:bg-gray-800 rounded w-36 mb-4" />
            <div className="h-48 bg-gray-50 dark:bg-gray-800 rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  )

  if (!patterns || !patterns.summary || patterns.summary.total === 0) return (
    <div className="p-4 lg:p-6 space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-100">Analytics</h1>
        <p className="text-sm text-gray-400 mt-0.5">Pattern analysis across your applications</p>
      </div>
      <div className={`${card} p-12 text-center`}>
        <div className="w-12 h-12 rounded-full bg-brand-50 dark:bg-brand-800/20 flex items-center justify-center mx-auto mb-4">
          <TrendingUp size={20} className="text-brand-600 dark:text-brand-400" />
        </div>
        <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">No data to analyse yet</p>
        <p className="text-sm text-gray-400">Add at least 5 applications on the Board and your patterns will appear here.</p>
      </div>
    </div>
  )

  const sourceData = Object.entries(patterns.breakdowns.bySource).map(([name, d]) => ({ name, responseRate: d.responseRate, total: d.total }))
  const resumeData = Object.entries(patterns.breakdowns.byResumeVersion).map(([name, d]) => ({ name, responseRate: d.responseRate, total: d.total }))
  const statusData = Object.entries(patterns.summary.byStatus).map(([name, value]) => ({ name, value: value as number }))
  const velocityData = Object.entries(patterns.velocity).map(([key, count]) => ({ name: key.replace('week_', 'W-').replace('_ago', ''), count })).reverse()
  // v3.1: salary distribution bar data
  const salaryDistributionData = patterns.salaryDistribution ?? []

  // v2.1: funnel chart data - show count as bar, label shows conversion from prev
  const funnelData = (patterns.funnel?.stages ?? []).map(s => ({
    stage: s.stage,
    count: s.count,
    label: s.stage === 'Applied' ? `${s.count}` : `${s.conversionFromPrev}%`,
  }))

  // v2.1: response rate time series - filter out leading empty weeks for cleaner chart
  const rawTimeSeries = patterns.responseRateTimeSeries ?? []
  const firstNonEmpty = rawTimeSeries.findIndex(p => p.total > 0)
  const timeSeriesData = firstNonEmpty >= 0 ? rawTimeSeries.slice(firstNonEmpty) : rawTimeSeries

  // v2.1: status history stacked bar - filter out empty weeks
  const statusHistoryData = (patterns.statusHistory ?? []).filter(
    p => p.applied + p.screened + p.interview + p.offer + p.rejected > 0
  )

  const tickStyle = { fontSize: 11, fill: 'currentColor' }
  const tooltipStyle = { fontSize: 12, backgroundColor: 'var(--tooltip-bg, #fff)', border: '1px solid #e5e7eb', borderRadius: 8 }

  // v3.3.0: response timing + direct rejections
  const timing = patterns.responseTiming
  const timingReady = !!timing && timing.medianDaysToFirstResponse != null && timing.sampleSize >= MIN_TIMING_SAMPLE
  const direct = patterns.directRejections

  return (
    <div className="p-4 lg:p-6 space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-100">Analytics</h1>
        <p className="text-sm text-gray-400 mt-0.5">Pattern analysis across your applications</p>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total applied', value: patterns.summary.total, icon: Target, color: 'text-brand-600 dark:text-brand-400' },
          { label: 'Response rate', value: `${patterns.summary.responseRate}%`, icon: TrendingUp, color: 'text-green-600 dark:text-green-400' },
          { label: 'Interviews', value: patterns.summary.byStatus.interview ?? 0, icon: Zap, color: 'text-amber-600 dark:text-amber-400' },
          { label: 'Offers', value: patterns.summary.byStatus.offer ?? 0, icon: Zap, color: 'text-green-600 dark:text-green-400' },
        ].map(({ label, value, icon: Icon, color }) => (
          <div key={label} className={`${card} p-4`}>
            <div className={`${color} mb-2`}><Icon size={16} /></div>
            <p className="text-2xl font-semibold text-gray-900 dark:text-gray-100">{value}</p>
            <p className="text-xs text-gray-400 mt-0.5">{label}</p>
          </div>
        ))}
      </div>

      {/* v3.3.0: response timing + direct rejections */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className={`${card} p-4`}>
          <div className="text-brand-600 dark:text-brand-400 mb-2"><Clock size={16} /></div>
          <p className="text-2xl font-semibold text-gray-900 dark:text-gray-100">
            {timingReady
              ? `${timing!.medianDaysToFirstResponse} ${timing!.medianDaysToFirstResponse === 1 ? 'day' : 'days'}`
              : '-'}
          </p>
          <p className="text-xs text-gray-400 mt-0.5">Median time to first response</p>
          <p className="text-xs text-gray-300 dark:text-gray-600 mt-1">
            {timingReady ? `Across ${timing!.sampleSize} applications` : 'Not enough data yet'}
          </p>
        </div>
        {direct && (
          <div className={`${card} p-4`}>
            <div className="text-red-500 dark:text-red-400 mb-2"><XCircle size={16} /></div>
            <p className="text-2xl font-semibold text-gray-900 dark:text-gray-100">{direct.rate}%</p>
            <p className="text-xs text-gray-400 mt-0.5">Direct rejections</p>
            <p className="text-xs text-gray-300 dark:text-gray-600 mt-1">
              {direct.count} rejected without a screen
            </p>
          </div>
        )}
      </div>

      {/* Highlights */}
      {(patterns.highlights.bestSource || patterns.highlights.bestResumeVersion) && (
        <div className="bg-brand-50 dark:bg-brand-800/10 border border-brand-100 dark:border-brand-800/30 rounded-xl p-4">
          <p className="text-xs font-medium text-brand-600 dark:text-brand-400 uppercase tracking-wide mb-3">Top insights</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            {patterns.highlights.bestSource && (
              <div>
                <p className="text-gray-400 text-xs mb-0.5">Best source</p>
                <p className="font-medium text-brand-800 dark:text-brand-300">{patterns.highlights.bestSource.name}</p>
                <p className="text-xs text-brand-600 dark:text-brand-400">{patterns.highlights.bestSource.responseRate}% response rate</p>
              </div>
            )}
            {patterns.highlights.bestResumeVersion && (
              <div>
                <p className="text-gray-400 text-xs mb-0.5">Best resume</p>
                <p className="font-medium text-brand-800 dark:text-brand-300">{patterns.highlights.bestResumeVersion.name}</p>
                <p className="text-xs text-brand-600 dark:text-brand-400">{patterns.highlights.bestResumeVersion.responseRate}% response rate</p>
              </div>
            )}
            {patterns.highlights.bestCompanySize && (
              <div>
                <p className="text-gray-400 text-xs mb-0.5">Best company size</p>
                <p className="font-medium text-brand-800 dark:text-brand-300">{patterns.highlights.bestCompanySize.name}</p>
                <p className="text-xs text-brand-600 dark:text-brand-400">{patterns.highlights.bestCompanySize.responseRate}% response rate</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* v3.1: Salary insights */}
      {(patterns.salaryInsights?.expectedCount > 0 || patterns.salaryInsights?.offeredCount > 0) && (
        <div className="bg-green-50 dark:bg-green-900/10 border border-green-100 dark:border-green-800/30 rounded-xl p-4">
          <p className="text-xs font-medium text-green-600 dark:text-green-400 uppercase tracking-wide mb-3">
            Salary insights {patterns.salaryInsights.dominantCurrency ? `(${patterns.salaryInsights.dominantCurrency})` : ''}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            {patterns.salaryInsights.avgExpectedSalary != null && (
              <div>
                <p className="text-gray-400 text-xs mb-0.5">Avg expected ({patterns.salaryInsights.expectedCount} apps)</p>
                <p className="font-medium text-green-800 dark:text-green-300">{patterns.salaryInsights.avgExpectedSalary.toLocaleString()} {patterns.salaryInsights.dominantCurrency}</p>
              </div>
            )}
            {patterns.salaryInsights.avgOfferedSalary != null && (
              <div>
                <p className="text-gray-400 text-xs mb-0.5">Avg offered ({patterns.salaryInsights.offeredCount} offers)</p>
                <p className="font-medium text-green-800 dark:text-green-300">{patterns.salaryInsights.avgOfferedSalary.toLocaleString()} {patterns.salaryInsights.dominantCurrency}</p>
              </div>
            )}
            {patterns.salaryInsights.offerVsExpectedDiff != null && (
              <div>
                <p className="text-gray-400 text-xs mb-0.5">Offer vs expectation</p>
                <p className="font-medium text-green-800 dark:text-green-300">
                  {patterns.salaryInsights.offerVsExpectedDiff >= 0 ? '+' : ''}{patterns.salaryInsights.offerVsExpectedDiff.toLocaleString()} {patterns.salaryInsights.dominantCurrency} ({patterns.salaryInsights.offerVsExpectedPct}%)
                </p>
              </div>
            )}
          </div>
          {patterns.salaryInsights.excludedCurrencyCount > 0 && (
            <p className="text-xs text-green-600/70 dark:text-green-400/60 mt-3">
              {patterns.salaryInsights.excludedCurrencyCount} application{patterns.salaryInsights.excludedCurrencyCount !== 1 ? 's' : ''} in a different currency excluded from these stats.
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* v2.1: Funnel chart */}
        {funnelData.length > 0 && (
          <div className={`${card} p-5`}>
            <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Application funnel</p>
            <p className="text-xs text-gray-400 mb-4">Highest stage each application ever reached</p>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={funnelData} barSize={40}>
                <XAxis dataKey="stage" tick={tickStyle} />
                <YAxis tick={tickStyle} allowDecimals={false} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value: number, _name: string, props: any) => [
                    `${value} apps (${props.payload.label})`,
                    'Count',
                  ]}
                />
                <Bar dataKey="count" radius={[4, 4, 0, 0]} label={<FunnelLabel />}>
                  {funnelData.map((d) => (
                    <Cell key={d.stage} fill={STATUS_COLOR[d.stage.toLowerCase()] ?? COLORS[0]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* v2.1: Response rate over time line chart */}
        {timeSeriesData.length > 0 && (
          <div className={`${card} p-5`}>
            <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Response rate over time</p>
            <p className="text-xs text-gray-400 mb-4">Weekly response rate for applications sent each week</p>
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={timeSeriesData}>
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.08} />
                <XAxis dataKey="week" tick={tickStyle} />
                <YAxis tick={tickStyle} unit="%" domain={[0, 100]} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(v: number, _: string, props: any) => [
                    `${v}% (${props.payload.total} apps)`,
                    'Response rate',
                  ]}
                />
                <Line
                  type="monotone"
                  dataKey="responseRate"
                  stroke="#7f77dd"
                  strokeWidth={2}
                  dot={{ r: 3, fill: '#7f77dd' }}
                  activeDot={{ r: 5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Response rate by source */}
        <div className={`${card} p-5`}>
          <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-4">Response rate by source</p>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={sourceData} barSize={28}>
              <XAxis dataKey="name" tick={tickStyle} />
              <YAxis tick={tickStyle} unit="%" />
              <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${v}%`, 'Response rate']} />
              <Bar dataKey="responseRate" fill="#7f77dd" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Status breakdown pie */}
        <div className={`${card} p-5`}>
          <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-4">Status breakdown</p>
          <ResponsiveContainer width="100%" height={280}>
            <PieChart margin={{ top: 10, right: 10, bottom: 0, left: 10 }}>
              <Pie
                data={statusData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="45%"
                outerRadius={75}
                innerRadius={38}
                paddingAngle={2}
                labelLine={false}
                label={({ cx, cy, midAngle, innerRadius, outerRadius, percent }) => {
                  if (percent < 0.05) return null
                  const RADIAN = Math.PI / 180
                  const radius = innerRadius + (outerRadius - innerRadius) * 0.5
                  const x = cx + radius * Math.cos(-midAngle * RADIAN)
                  const y = cy + radius * Math.sin(-midAngle * RADIAN)
                  return (
                    <text x={x} y={y} fill="white" textAnchor="middle" dominantBaseline="central" fontSize={11} fontWeight={500}>
                      {`${Math.round(percent * 100)}%`}
                    </text>
                  )
                }}
              >
                {statusData.map((d) => (
                  <Cell key={d.name} fill={STATUS_COLOR[d.name] ?? COLORS[0]} />
                ))}
              </Pie>
              <Legend
                iconType="circle"
                iconSize={8}
                layout="horizontal"
                verticalAlign="bottom"
                align="center"
                wrapperStyle={{ fontSize: 11, paddingTop: 16 }}
                formatter={(value, entry: any) => (
                  <span style={{ color: entry.color }}>
                    {value} ({entry.payload.value})
                  </span>
                )}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(value: number, name: string) => [`${value} apps`, name]}
              />
            </PieChart>
          </ResponsiveContainer>
        </div>

        {/* Resume version */}
        <div className={`${card} p-5`}>
          <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-4">Response rate by resume version</p>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={resumeData} barSize={28}>
              <XAxis dataKey="name" tick={tickStyle} />
              <YAxis tick={tickStyle} unit="%" />
              <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${v}%`, 'Response rate']} />
              <Bar dataKey="responseRate" fill="#1d9e75" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Weekly velocity */}
        <div className={`${card} p-5`}>
          <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-4">Weekly application velocity</p>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={velocityData} barSize={28}>
              <XAxis dataKey="name" tick={tickStyle} />
              <YAxis tick={tickStyle} allowDecimals={false} />
              <Tooltip contentStyle={tooltipStyle} />
              <Bar dataKey="count" fill="#ef9f27" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* v3.1: Salary distribution */}
        {salaryDistributionData.length > 0 && (
          <div className={`${card} p-5`}>
            <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Expected salary distribution {patterns.salaryInsights?.dominantCurrency ? `(${patterns.salaryInsights.dominantCurrency})` : ''}
            </p>
            <p className="text-xs text-gray-400 mb-4">Applications bucketed by expected salary</p>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={salaryDistributionData} barSize={28}>
                <XAxis dataKey="range" tick={tickStyle} />
                <YAxis tick={tickStyle} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${v} apps`, 'Count']} />
                <Bar dataKey="count" fill="#d85a30" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* v2.1: Status history stacked bar */}
        {statusHistoryData.length > 0 && (
          <div className={`${card} p-5 lg:col-span-2`}>
            <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Application status history</p>
            <p className="text-xs text-gray-400 mb-4">Current status of applications grouped by the week they were sent</p>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={statusHistoryData} barSize={24}>
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.08} />
                <XAxis dataKey="week" tick={tickStyle} />
                <YAxis tick={tickStyle} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend
                  iconType="circle"
                  iconSize={8}
                  wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
                />
                {(['applied', 'screened', 'interview', 'offer', 'rejected'] as const).map(s => (
                  <Bar
                    key={s}
                    dataKey={s}
                    stackId="a"
                    fill={STATUS_HISTORY_COLORS[s]}
                    name={s.charAt(0).toUpperCase() + s.slice(1)}
                    radius={s === 'rejected' ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

      </div>
    </div>
  )
}
