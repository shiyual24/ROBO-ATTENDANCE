import React from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DailyAttendancePoint } from '../../types/models.ts';

interface AttendanceChartProps {
  data: DailyAttendancePoint[];
  mode?: 'club' | 'member';
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: DailyAttendancePoint }>;
  mode: 'club' | 'member';
}

const ChartTooltip: React.FC<CustomTooltipProps> = ({ active, payload, mode }) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;
  return (
    <div
      style={{
        backgroundColor: 'var(--bg-card)',
        border: '1px solid var(--border-strong)',
        borderRadius: 'var(--radius-md)',
        padding: '9px 12px',
        boxShadow: 'var(--shadow-md)',
        fontSize: '0.8rem',
        minWidth: 152,
      }}
    >
      <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>
        {pt.label}
      </div>
      {mode === 'club' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ color: 'var(--text-secondary)' }}>Attendance</span>
            <strong className="tabular-nums" style={{ color: 'var(--text-primary)' }}>
              {pt.percentage === null ? '—' : `${pt.percentage.toFixed(1)}%`}
            </strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ color: 'var(--status-present)' }}>Present</span>
            <span className="tabular-nums">{pt.present}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ color: 'var(--status-absent)' }}>Absent</span>
            <span className="tabular-nums">{pt.absent}</span>
          </div>
          {pt.leave > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
              <span style={{ color: 'var(--status-leave)' }}>Leave</span>
              <span className="tabular-nums">{pt.leave}</span>
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ color: 'var(--text-secondary)' }}>Status</span>
          <strong style={{ color: 'var(--text-primary)' }}>
            {pt.statusLabel ?? (pt.present > 0 ? 'Present' : pt.absent > 0 ? 'Absent' : pt.leave > 0 ? 'Leave' : 'No record')}
          </strong>
        </div>
      )}
    </div>
  );
};

export const AttendanceChart: React.FC<AttendanceChartProps> = ({
  data,
  mode = 'club',
}) => {
  if (data.length === 0) {
    return (
      <div className="empty-state" style={{ padding: '48px 16px' }}>
        <p className="empty-state-title">No attendance records for this period</p>
        <p className="empty-state-text">
          Daily trends will appear here once attendance entries are recorded.
        </p>
      </div>
    );
  }

  return (
    <div style={{ width: '100%', height: 256 }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
          <defs>
            <linearGradient id="attendanceAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="var(--accent)" stopOpacity={0.22} />
              <stop offset="95%" stopColor="var(--accent)" stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid
            strokeDasharray="3 3"
            vertical={false}
            stroke="var(--chart-grid)"
          />
          <XAxis
            dataKey="label"
            tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
            axisLine={{ stroke: 'var(--border)' }}
            tickLine={false}
            minTickGap={22}
          />
          <YAxis
            width={40}
            domain={[0, 100]}
            ticks={[0, 25, 50, 75, 100]}
            tickFormatter={(v) => `${v}%`}
            tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip content={<ChartTooltip mode={mode} />} />
          <Area
            type="monotone"
            dataKey="percentage"
            stroke="var(--accent)"
            strokeWidth={2.2}
            fillOpacity={1}
            fill="url(#attendanceAreaGrad)"
            connectNulls
            dot={data.length <= 16 ? { r: 3, fill: 'var(--bg-card)', stroke: 'var(--accent)', strokeWidth: 2 } : false}
            activeDot={{ r: 5, fill: 'var(--accent)', stroke: 'var(--bg-card)', strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
};
