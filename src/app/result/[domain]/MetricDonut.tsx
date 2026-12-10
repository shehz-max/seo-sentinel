"use client";

import { PieChart, Pie, Cell, ResponsiveContainer } from "recharts";

export default function MetricDonut({ data, colors }: { data: { value: number }[]; colors: string[] }) {
    return (
        <div className="h-24 w-full">
            <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                    <Pie data={data} dataKey="value" innerRadius={18} outerRadius={30} startAngle={180} endAngle={0}>
                        {data.map((entry, index) => <Cell key={index} fill={colors[index]} />)}
                    </Pie>
                </PieChart>
            </ResponsiveContainer>
        </div>
    );
}
