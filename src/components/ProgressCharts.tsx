import { TrendingUp } from 'lucide-react';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts';

const colors = ['#94a3b8', '#3b82f6', '#6366f1', '#f59e0b', '#8b5cf6', '#10b981', '#0d9488', '#0891b2'];

/** Uses the exact same derived stage counts as the dashboard's text summary. */
export function ProgressCharts({ stages, total }: { stages: Map<string, number>; total: number }) {
  const data = [...stages].map(([name, value], index) => ({ name, value, color: colors[index % colors.length] }));
  return <div className="grid grid-cols-1 gap-4 @min-[42rem]:grid-cols-[minmax(13rem,1fr)_minmax(0,1.8fr)]">
    <section aria-labelledby="distribution-title" className="min-w-0 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
      <h2 id="distribution-title" className="text-base font-bold text-gray-900 flex items-center gap-2"><TrendingUp className="w-5 h-5 text-indigo-600" aria-hidden="true" />Progress Breakdown</h2>
      <p className="text-xs text-slate-600 mt-1">Current production stage for each chapter, where recorded, including the introduction.</p>
      <div className="relative h-[clamp(11rem,28vh,15rem)] my-4 flex items-center justify-center">
        {total > 0 && <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={data} cx="50%" cy="50%" innerRadius={65} outerRadius={85} paddingAngle={4} dataKey="value" nameKey="name">{data.map(item => <Cell key={item.name} fill={item.color} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer>}
        <div className="absolute flex flex-col items-center text-center pointer-events-none"><span className="text-3xl font-extrabold text-gray-900">{total}</span><span className="text-[11px] uppercase tracking-wider font-semibold text-slate-600">Chapters</span></div>
      </div>
      {total === 0 && <p className="text-sm text-gray-600 text-center">No chapters to chart yet.</p>}
    </section>
    <section aria-labelledby="production-title" className="min-w-0 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
      <h2 id="production-title" className="text-base font-bold text-gray-900">Current Production Stages</h2>
      <p className="text-xs text-slate-600 mt-1">Recorded production stages across all chapters, including the introduction.</p>
      <div className="h-[clamp(11rem,28vh,15rem)] my-4">
        {total > 0 && <ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{ top: 20, right: 30, left: -20, bottom: 5 }} barSize={32}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" /><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#475569', fontSize: 11, fontWeight: 500 }} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#475569', fontSize: 11, fontWeight: 500 }} /><Tooltip cursor={{ fill: '#f8fafc' }} /><Bar dataKey="value" name="Chapters" radius={[4, 4, 0, 0]}>{data.map(item => <Cell key={item.name} fill={item.color} />)}</Bar></BarChart></ResponsiveContainer>}
      </div>
      <div className="grid grid-cols-2 gap-3 @min-[48rem]:grid-cols-4 pt-2 border-t border-gray-50" aria-label="Stage chart legend">{data.map(item => <div key={item.name} className="flex flex-col space-y-1"><div className="flex items-center gap-1.5 text-xs font-semibold text-gray-700"><span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} /><span>{item.name}</span></div><div className="flex items-baseline space-x-1.5 pl-4"><span className="text-lg font-bold text-gray-900">{item.value}</span><span className="text-xs text-slate-600 font-medium">({Math.round(item.value / total * 100)}%)</span></div></div>)}</div>
    </section>
  </div>;
}
