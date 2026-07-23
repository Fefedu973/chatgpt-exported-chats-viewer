// Analytics Dashboard Component
// Comprehensive statistics and charts for ChatGPT data

import { useEffect, useMemo, useState, memo } from 'react';
import {
    AreaChart,
    Area,
    BarChart,
    Bar,
    PieChart,
    Pie,
    XAxis,
    YAxis,
    CartesianGrid,
    RadarChart,
    Radar,
    PolarGrid,
    PolarAngleAxis,
    PolarRadiusAxis,
    Brush
} from 'recharts';
import { format, parseISO } from 'date-fns';
import {
    MessageSquare,
    Users,
    Bot,
    Clock,
    Brain,
    Globe,
    Code,
    TrendingUp,
    Calendar,
    Hash,
    Zap,
    FileText,
    BarChart3,
    PieChartIcon,
    Activity,
    Loader2
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ChartContainer, ChartTooltip, ChartTooltipContent, ChartLegend, ChartLegendContent, type ChartConfig } from '@/components/ui/chart';
import { useAppStore } from '@/lib/store';
import {
    calculateFullStatistics,
    getActivityHeatmap,
    getConversationTimeline,
    getModelUsageOverTime,
    getMessageLengthDistribution,
    getThinkingTimeStats,
    formatDuration,
    formatNumber
} from '@/lib/analytics';
import { cn } from '@/lib/utils';

// Generate a color from a spectrum based on index
function generateColor(index: number, total: number): string {
    // Use a rainbow-like distribution across the hue spectrum
    // Avoid too similar colors by spreading across 0-360 degrees
    const hue = (index * 360 / Math.max(total, 1) + 30) % 360;
    // Use oklch for consistent perceptual lightness
    return `oklch(0.65 0.18 ${hue})`;
}

// Pre-defined colors for common models, others will be auto-generated
const KNOWN_MODEL_COLORS: Record<string, string> = {
    'gpt-4': 'oklch(0.65 0.17 145)',
    'gpt-4-turbo': 'oklch(0.55 0.15 145)',
    'gpt-4o': 'oklch(0.60 0.20 260)',
    'gpt-4o-mini': 'oklch(0.70 0.20 280)',
    'gpt-3.5-turbo': 'oklch(0.75 0.18 70)',
    'o1': 'oklch(0.70 0.20 0)',
    'o1-mini': 'oklch(0.75 0.18 10)',
    'o1-preview': 'oklch(0.65 0.22 350)',
    'o3': 'oklch(0.65 0.18 200)',
    'o3-mini': 'oklch(0.70 0.15 210)',
    'o4-mini': 'oklch(0.72 0.16 180)',
    'gpt-4.1': 'oklch(0.58 0.19 140)',
    'gpt-4.5': 'oklch(0.62 0.18 150)',
    'claude': 'oklch(0.68 0.17 45)',
    'gemini': 'oklch(0.63 0.19 310)'
};

// Get color for a model, generating one if not known
function getModelColor(model: string, index: number, total: number): string {
    return KNOWN_MODEL_COLORS[model] || generateColor(index, total);
}

const timelineChartConfig = {
    conversations: {
        label: "Conversations",
        color: "oklch(0.809 0.105 251.813)"
    },
    total: {
        label: "Total",
        color: "oklch(0.623 0.214 259.815)"
    }
} satisfies ChartConfig;

const messageDistConfig = {
    count: {
        label: "Count",
        color: "oklch(0.809 0.105 251.813)"
    }
} satisfies ChartConfig;

const thinkingChartConfig = {
    count: {
        label: "Sessions",
        color: "oklch(0.488 0.243 264.376)"
    }
} satisfies ChartConfig;

const messageLengthConfig = {
    user: {
        label: "Your Messages",
        color: "oklch(0.809 0.105 251.813)"
    },
    assistant: {
        label: "AI Responses",
        color: "oklch(0.623 0.214 259.815)"
    }
} satisfies ChartConfig;

const hourlyActivityConfig = {
    count: {
        label: "Conversations",
        color: "oklch(0.546 0.245 262.881)"
    }
} satisfies ChartConfig;

const dailyActivityConfig = {
    count: {
        label: "Conversations",
        color: "oklch(0.488 0.243 264.376)"
    }
} satisfies ChartConfig;

const featureRadarConfig = {
    value: {
        label: "Usage",
        color: "oklch(0.809 0.105 251.813)"
    }
} satisfies ChartConfig;

// Format model name for display
function formatModelName(model: string): string {
    if (!model) return 'Unknown';

    const modelMap: Record<string, string> = {
        'gpt-4': 'GPT-4',
        'gpt-4-turbo': 'GPT-4 Turbo',
        'gpt-4o': 'GPT-4o',
        'gpt-4o-mini': 'GPT-4o Mini',
        'gpt-3.5-turbo': 'GPT-3.5',
        'o1-preview': 'o1 Preview',
        'o1-mini': 'o1 Mini',
        'o1': 'o1',
        'o3': 'o3',
        'o3-mini': 'o3 Mini',
        'o4-mini': 'o4 Mini'
    };

    for (const [key, value] of Object.entries(modelMap)) {
        if (model.includes(key)) return value;
    }

    return model;
}

interface AnalyticsDashboardProps {
    className?: string;
}

export function AnalyticsDashboard({ className }: AnalyticsDashboardProps) {
    const { hasData, statistics, setStatistics } = useAppStore();
    const [isLoading, setIsLoading] = useState(true);
    const [heatmapData, setHeatmapData] = useState<{ data: { day: number; hour: number; count: number }[]; maxCount: number } | null>(null);
    const [timelineData, setTimelineData] = useState<{ dates: string[]; counts: number[]; cumulativeCounts: number[] } | null>(null);
    const [modelOverTime, setModelOverTime] = useState<{ dates: string[]; series: { model: string; data: number[] }[] } | null>(null);
    const [lengthDist, setLengthDist] = useState<{ userMessages: { range: string; count: number }[]; assistantMessages: { range: string; count: number }[] } | null>(null);
    const [thinkingStats, setThinkingStats] = useState<{ totalTime: number; avgTime: number; maxTime: number; distribution: { range: string; count: number }[]; conversationsWithThinking: number } | null>(null);
    const [activityPeriod, setActivityPeriod] = useState<'day' | 'week' | 'month'>('day');

    // Aggregate timeline data based on selected period
    const aggregatedTimelineData = useMemo(() => {
        if (!timelineData) return null;

        if (activityPeriod === 'day') {
            return timelineData.dates.map((date, i) => ({
                date,
                count: timelineData.counts[i] || 0
            }));
        }

        // Group by week or month
        const grouped = new Map<string, number>();

        timelineData.dates.forEach((date, i) => {
            const d = parseISO(date);
            let key: string;

            if (activityPeriod === 'week') {
                // Get start of week (Sunday)
                const startOfWeek = new Date(d);
                startOfWeek.setDate(d.getDate() - d.getDay());
                key = format(startOfWeek, 'yyyy-MM-dd');
            } else {
                // Month
                key = format(d, 'yyyy-MM');
            }

            grouped.set(key, (grouped.get(key) || 0) + (timelineData.counts[i] || 0));
        });

        return Array.from(grouped.entries())
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([date, count]) => ({ date, count }));
    }, [timelineData, activityPeriod]);

    // Create dynamic chart config based on actual models in data
    const dynamicModelConfig = useMemo((): ChartConfig => {
        if (!statistics) return {};
        const models = Object.keys(statistics.modelsUsed);
        const config: ChartConfig = {};
        models.forEach((model, index) => {
            config[model] = {
                label: formatModelName(model),
                color: getModelColor(model, index, models.length)
            };
        });
        return config;
    }, [statistics]);

    // Create dynamic config for model over time chart
    const dynamicModelTimeConfig = useMemo((): ChartConfig => {
        if (!modelOverTime) return {};
        const config: ChartConfig = {};
        modelOverTime.series.forEach((s, index) => {
            config[s.model] = {
                label: formatModelName(s.model),
                color: getModelColor(s.model, index, modelOverTime.series.length)
            };
        });
        return config;
    }, [modelOverTime]);

    // Load all analytics data
    useEffect(() => {
        if (!hasData) {
            setIsLoading(false);
            return;
        }

        const loadAnalytics = async () => {
            setIsLoading(true);
            try {
                const [stats, heatmap, timeline, modelTime, lengthDistribution, thinking] = await Promise.all([
                    calculateFullStatistics(),
                    getActivityHeatmap(),
                    getConversationTimeline(),
                    getModelUsageOverTime(),
                    getMessageLengthDistribution(),
                    getThinkingTimeStats()
                ]);

                setStatistics(stats);
                setHeatmapData(heatmap);
                setTimelineData(timeline);
                setModelOverTime(modelTime);
                setLengthDist(lengthDistribution);
                setThinkingStats(thinking);
            } catch (error) {
                console.error('Failed to load analytics:', error);
            } finally {
                setIsLoading(false);
            }
        };

        loadAnalytics();
    }, [hasData, setStatistics]);

    if (!hasData) {
        return (
            <div className={cn('flex items-center justify-center h-full text-muted-foreground', className)}>
                <div className="text-center">
                    <BarChart3 className="h-12 w-12 mx-auto mb-4 opacity-50" />
                    <p>Import your ChatGPT data to see analytics</p>
                </div>
            </div>
        );
    }

    if (isLoading) {
        return (
            <div className={cn('flex items-center justify-center h-full', className)}>
                <div className="text-center">
                    <Loader2 className="h-8 w-8 animate-spin mx-auto mb-4 text-primary" />
                    <p className="text-muted-foreground">Calculating statistics...</p>
                </div>
            </div>
        );
    }

    if (!statistics) {
        return (
            <div className={cn('flex items-center justify-center h-full text-muted-foreground', className)}>
                <p>Failed to load analytics</p>
            </div>
        );
    }

    return (
        <ScrollArea className={cn('h-full', className)}>
            <div className="p-6 space-y-6">
                {/* Overview Stats */}
                <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
                    <StatCard
                        title="Conversations"
                        value={formatNumber(statistics.totalConversations)}
                        icon={MessageSquare}
                        color="text-blue-500"
                    />
                    <StatCard
                        title="Total Messages"
                        value={formatNumber(statistics.totalMessages)}
                        icon={FileText}
                        color="text-green-500"
                    />
                    <StatCard
                        title="Your Messages"
                        value={formatNumber(statistics.totalUserMessages)}
                        icon={Users}
                        color="text-purple-500"
                    />
                    <StatCard
                        title="AI Responses"
                        value={formatNumber(statistics.totalAssistantMessages)}
                        icon={Bot}
                        color="text-orange-500"
                    />
                    <StatCard
                        title="Total Words"
                        value={formatNumber(statistics.totalWords)}
                        icon={Hash}
                        color="text-pink-500"
                    />
                    <StatCard
                        title="Thinking Time"
                        value={formatDuration(statistics.totalThinkingTime)}
                        icon={Brain}
                        color="text-indigo-500"
                    />
                </div>

                {/* Tabs for different analytics views */}
                <Tabs defaultValue="overview" className="w-full">
                    <TabsList className="grid w-full grid-cols-5">
                        <TabsTrigger value="overview">Overview</TabsTrigger>
                        <TabsTrigger value="activity">Activity</TabsTrigger>
                        <TabsTrigger value="models">Models</TabsTrigger>
                        <TabsTrigger value="features">Features</TabsTrigger>
                        <TabsTrigger value="content">Content</TabsTrigger>
                    </TabsList>

                    {/* Overview Tab */}
                    <TabsContent value="overview" className="space-y-6">
                        <div className="grid md:grid-cols-2 gap-6">
                            {/* Conversation Timeline */}
                            <Card>
                                <CardHeader>
                                    <CardTitle className="flex items-center gap-2">
                                        <TrendingUp className="h-5 w-5" />
                                        Conversation Growth
                                    </CardTitle>
                                    <CardDescription>Cumulative conversations over time</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    {timelineData && timelineData.dates.length > 0 && (
                                        <ChartContainer config={timelineChartConfig} className="min-h-[300px] w-full">
                                            <AreaChart
                                                accessibilityLayer
                                                data={timelineData.dates.map((date, i) => ({
                                                    date,
                                                    count: timelineData.counts[i],
                                                    cumulative: timelineData.cumulativeCounts[i]
                                                }))}
                                            >
                                                <CartesianGrid vertical={false} />
                                                <XAxis
                                                    dataKey="date"
                                                    tickLine={false}
                                                    axisLine={false}
                                                    tickMargin={8}
                                                    tickFormatter={(value) => format(parseISO(value), 'MMM yy')}
                                                    interval="preserveStartEnd"
                                                />
                                                <YAxis tickLine={false} axisLine={false} tickMargin={8} />
                                                <ChartTooltip
                                                    content={<ChartTooltipContent
                                                        labelFormatter={(value) => format(parseISO(value as string), 'MMM d, yyyy')}
                                                    />}
                                                />
                                                <Area
                                                    type="monotone"
                                                    dataKey="cumulative"
                                                    stroke="var(--color-conversations)"
                                                    fill="var(--color-conversations)"
                                                    fillOpacity={0.3}
                                                    name="Total Conversations"
                                                />
                                            </AreaChart>
                                        </ChartContainer>
                                    )}
                                </CardContent>
                            </Card>

                            {/* Model Distribution */}
                            <Card>
                                <CardHeader>
                                    <CardTitle className="flex items-center gap-2">
                                        <PieChartIcon className="h-5 w-5" />
                                        Model Distribution
                                    </CardTitle>
                                    <CardDescription>Conversations by AI model</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <ChartContainer config={dynamicModelConfig} className="min-h-[300px] w-full">
                                        <PieChart>
                                            <ChartTooltip content={<ChartTooltipContent hideLabel />} />
                                            <Pie
                                                data={Object.entries(statistics.modelsUsed).map(([model, count], index) => ({
                                                    name: formatModelName(model),
                                                    model,
                                                    value: count,
                                                    fill: dynamicModelConfig[model]?.color || getModelColor(model, index, Object.keys(statistics.modelsUsed).length)
                                                }))}
                                                cx="50%"
                                                cy="50%"
                                                innerRadius={60}
                                                outerRadius={100}
                                                paddingAngle={2}
                                                dataKey="value"
                                                nameKey="name"
                                                label={({ name, percent }) =>
                                                    percent > 0.05 ? `${name} (${(percent * 100).toFixed(0)}%)` : ''
                                                }
                                            />
                                            <ChartLegend content={<ChartLegendContent />} />
                                        </PieChart>
                                    </ChartContainer>
                                </CardContent>
                            </Card>

                            {/* Conversation Length Distribution */}
                            <Card>
                                <CardHeader>
                                    <CardTitle className="flex items-center gap-2">
                                        <BarChart3 className="h-5 w-5" />
                                        Conversation Length
                                    </CardTitle>
                                    <CardDescription>Distribution by message count</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <ChartContainer config={messageDistConfig} className="min-h-[300px] w-full">
                                        <BarChart accessibilityLayer data={statistics.conversationsByLength}>
                                            <CartesianGrid vertical={false} />
                                            <XAxis dataKey="range" tickLine={false} axisLine={false} tickMargin={8} />
                                            <YAxis tickLine={false} axisLine={false} tickMargin={8} />
                                            <ChartTooltip content={<ChartTooltipContent />} />
                                            <Bar dataKey="count" fill="var(--color-count)" radius={4} />
                                        </BarChart>
                                    </ChartContainer>
                                </CardContent>
                            </Card>

                            {/* Average Stats */}
                            <Card>
                                <CardHeader>
                                    <CardTitle className="flex items-center gap-2">
                                        <Activity className="h-5 w-5" />
                                        Averages
                                    </CardTitle>
                                    <CardDescription>Key metrics per conversation</CardDescription>
                                </CardHeader>
                                <CardContent className="space-y-4">
                                    <div className="flex justify-between items-center">
                                        <span className="text-muted-foreground">Messages per conversation</span>
                                        <span className="font-semibold">{statistics.avgMessagesPerConversation.toFixed(1)}</span>
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <span className="text-muted-foreground">Words per message</span>
                                        <span className="font-semibold">{statistics.avgWordsPerMessage.toFixed(1)}</span>
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <span className="text-muted-foreground">Total characters</span>
                                        <span className="font-semibold">{formatNumber(statistics.totalCharacters)}</span>
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <span className="text-muted-foreground">Unique models used</span>
                                        <span className="font-semibold">{Object.keys(statistics.modelsUsed).length}</span>
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <span className="text-muted-foreground">Custom GPTs used</span>
                                        <span className="font-semibold">{Object.keys(statistics.gizmoUsage).length}</span>
                                    </div>
                                </CardContent>
                            </Card>
                        </div>
                    </TabsContent>

                    {/* Activity Tab */}
                    <TabsContent value="activity" className="space-y-6">
                        <div className="grid md:grid-cols-2 gap-6">
                            {/* Hourly Activity */}
                            <Card>
                                <CardHeader>
                                    <CardTitle className="flex items-center gap-2">
                                        <Clock className="h-5 w-5" />
                                        Hourly Activity
                                    </CardTitle>
                                    <CardDescription>When you chat the most</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <ChartContainer config={hourlyActivityConfig} className="min-h-[300px] w-full">
                                        <BarChart
                                            accessibilityLayer
                                            data={statistics.hourlyActivity.map((count, hour) => ({
                                                hour: `${hour}:00`,
                                                count
                                            }))}
                                        >
                                            <CartesianGrid strokeDasharray="3 3" />
                                            <XAxis dataKey="hour" interval={2} />
                                            <YAxis />
                                            <ChartTooltip content={<ChartTooltipContent />} />
                                            <Bar dataKey="count" fill="var(--color-count)" radius={[2, 2, 0, 0]} />
                                        </BarChart>
                                    </ChartContainer>
                                </CardContent>
                            </Card>

                            {/* Activity Heatmap */}
                            <Card>
                                <CardHeader>
                                    <CardTitle className="flex items-center gap-2">
                                        <Calendar className="h-5 w-5" />
                                        Weekly Heatmap
                                    </CardTitle>
                                    <CardDescription>Activity by day and hour</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    {heatmapData && (
                                        <ActivityHeatmap data={heatmapData.data} maxCount={heatmapData.maxCount} />
                                    )}
                                </CardContent>
                            </Card>

                            {/* Daily Activity */}
                            <Card className="md:col-span-2">
                                <CardHeader>
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <CardTitle className="flex items-center gap-2">
                                                <TrendingUp className="h-5 w-5" />
                                                Activity Over Time
                                            </CardTitle>
                                            <CardDescription>Conversations over time (use brush to zoom)</CardDescription>
                                        </div>
                                        <Select value={activityPeriod} onValueChange={(v) => setActivityPeriod(v as 'day' | 'week' | 'month')}>
                                            <SelectTrigger className="w-[120px]">
                                                <SelectValue placeholder="Period" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="day">Daily</SelectItem>
                                                <SelectItem value="week">Weekly</SelectItem>
                                                <SelectItem value="month">Monthly</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>
                                </CardHeader>
                                <CardContent>
                                    {aggregatedTimelineData && aggregatedTimelineData.length > 0 && (
                                        <ChartContainer config={dailyActivityConfig} className="min-h-[300px] w-full">
                                            <AreaChart
                                                accessibilityLayer
                                                data={aggregatedTimelineData}
                                            >
                                                <CartesianGrid strokeDasharray="3 3" />
                                                <XAxis
                                                    dataKey="date"
                                                    tickFormatter={(value) => {
                                                        if (activityPeriod === 'month') {
                                                            return format(parseISO(value + '-01'), 'MMM yy');
                                                        }
                                                        return format(parseISO(value), activityPeriod === 'week' ? 'MMM d' : 'MMM yy');
                                                    }}
                                                    interval="preserveStartEnd"
                                                />
                                                <YAxis />
                                                <ChartTooltip
                                                    content={<ChartTooltipContent labelFormatter={(value) => {
                                                        const dateStr = value as string;
                                                        if (activityPeriod === 'month') {
                                                            return format(parseISO(dateStr + '-01'), 'MMMM yyyy');
                                                        } else if (activityPeriod === 'week') {
                                                            return `Week of ${format(parseISO(dateStr), 'MMM d, yyyy')}`;
                                                        }
                                                        return format(parseISO(dateStr), 'MMM d, yyyy');
                                                    }} />}
                                                />
                                                <Area
                                                    type="monotone"
                                                    dataKey="count"
                                                    stroke="var(--color-count)"
                                                    fill="var(--color-count)"
                                                    fillOpacity={0.3}
                                                    name="Conversations"
                                                />
                                                {aggregatedTimelineData.length > 30 && (
                                                    <Brush
                                                        dataKey="date"
                                                        height={40}
                                                        stroke="var(--color-count)"
                                                        fill="transparent"
                                                        travellerWidth={10}
                                                        tickFormatter={(value) => format(parseISO(value), 'MMM yy')}
                                                    />
                                                )}
                                            </AreaChart>
                                        </ChartContainer>
                                    )}
                                </CardContent>
                            </Card>
                        </div>
                    </TabsContent>

                    {/* Models Tab */}
                    <TabsContent value="models" className="space-y-6">
                        <div className="grid md:grid-cols-2 gap-6">
                            {/* Model Usage Over Time */}
                            <Card className="md:col-span-2">
                                <CardHeader>
                                    <CardTitle className="flex items-center gap-2">
                                        <Bot className="h-5 w-5" />
                                        Model Usage Over Time
                                    </CardTitle>
                                    <CardDescription>How your model preferences evolved</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    {modelOverTime && modelOverTime.dates.length > 0 && (
                                        <ChartContainer config={dynamicModelTimeConfig} className="min-h-[400px] w-full">
                                            <AreaChart
                                                accessibilityLayer
                                                data={modelOverTime.dates.map((date, i) => {
                                                    const point: Record<string, unknown> = { date };
                                                    modelOverTime.series.forEach(s => {
                                                        point[s.model] = s.data[i];
                                                    });
                                                    return point;
                                                })}
                                            >
                                                <CartesianGrid strokeDasharray="3 3" />
                                                <XAxis
                                                    dataKey="date"
                                                    tickFormatter={(value) => format(parseISO(value + '-01'), 'MMM yy')}
                                                />
                                                <YAxis />
                                                <ChartTooltip
                                                    content={<ChartTooltipContent labelFormatter={(value) => format(parseISO(value + '-01'), 'MMMM yyyy')} />}
                                                />
                                                <ChartLegend content={<ChartLegendContent />} />
                                                {modelOverTime.series.map((s, index) => (
                                                    <Area
                                                        key={s.model}
                                                        type="monotone"
                                                        dataKey={s.model}
                                                        stackId="1"
                                                        stroke={dynamicModelTimeConfig[s.model]?.color || getModelColor(s.model, index, modelOverTime.series.length)}
                                                        fill={dynamicModelTimeConfig[s.model]?.color || getModelColor(s.model, index, modelOverTime.series.length)}
                                                        fillOpacity={0.6}
                                                        name={formatModelName(s.model)}
                                                    />
                                                ))}
                                            </AreaChart>
                                        </ChartContainer>
                                    )}
                                </CardContent>
                            </Card>

                            {/* Model Stats Table */}
                            <Card>
                                <CardHeader>
                                    <CardTitle>Model Statistics</CardTitle>
                                    <CardDescription>Detailed breakdown by model</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <div className="space-y-3">
                                        {Object.entries(statistics.modelsUsed)
                                            .sort((a, b) => b[1] - a[1])
                                            .map(([model, count]) => {
                                                const percentage = (count / statistics.totalConversations) * 100;
                                                return (
                                                    <div key={model} className="space-y-1">
                                                        <div className="flex justify-between text-sm">
                                                            <span>{formatModelName(model)}</span>
                                                            <span className="text-muted-foreground">
                                                                {count} ({percentage.toFixed(1)}%)
                                                            </span>
                                                        </div>
                                                        <Progress value={percentage} className="h-2" />
                                                    </div>
                                                );
                                            })}
                                    </div>
                                </CardContent>
                            </Card>

                            {/* Custom GPTs */}
                            <Card>
                                <CardHeader>
                                    <CardTitle>Custom GPTs</CardTitle>
                                    <CardDescription>Your most used custom GPTs</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    {Object.keys(statistics.gizmoUsage).length === 0 ? (
                                        <p className="text-muted-foreground text-center py-8">
                                            No custom GPTs used
                                        </p>
                                    ) : (
                                        <div className="space-y-3">
                                            {Object.entries(statistics.gizmoUsage)
                                                .sort((a, b) => b[1] - a[1])
                                                .slice(0, 10)
                                                .map(([gizmo, count]) => (
                                                    <div key={gizmo} className="flex justify-between items-center">
                                                        <span className="text-sm truncate max-w-50">{gizmo}</span>
                                                        <Badge variant="secondary">{count}</Badge>
                                                    </div>
                                                ))}
                                        </div>
                                    )}
                                </CardContent>
                            </Card>
                        </div>
                    </TabsContent>

                    {/* Features Tab */}
                    <TabsContent value="features" className="space-y-6">
                        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                            {/* Feature Usage */}
                            <Card>
                                <CardHeader>
                                    <CardTitle className="flex items-center gap-2">
                                        <Zap className="h-5 w-5" />
                                        Feature Usage
                                    </CardTitle>
                                    <CardDescription>Advanced features in your chats</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <ChartContainer config={featureRadarConfig} className="min-h-[250px] w-full">
                                        <RadarChart
                                            data={[
                                                { feature: 'Web Search', value: statistics.featureUsage.webSearch, fullMark: statistics.totalConversations },
                                                { feature: 'Code', value: statistics.featureUsage.codeExecution, fullMark: statistics.totalConversations },
                                                { feature: 'Thinking', value: statistics.featureUsage.thinking, fullMark: statistics.totalConversations }
                                            ]}
                                        >
                                            <PolarGrid />
                                            <PolarAngleAxis dataKey="feature" />
                                            <PolarRadiusAxis angle={30} domain={[0, 'auto']} />
                                            <Radar
                                                name="Usage"
                                                dataKey="value"
                                                stroke="var(--color-value)"
                                                fill="var(--color-value)"
                                                fillOpacity={0.5}
                                            />
                                            <ChartTooltip content={<ChartTooltipContent />} />
                                        </RadarChart>
                                    </ChartContainer>
                                </CardContent>
                            </Card>

                            {/* Thinking Stats */}
                            <Card>
                                <CardHeader>
                                    <CardTitle className="flex items-center gap-2">
                                        <Brain className="h-5 w-5" />
                                        Thinking Analysis
                                    </CardTitle>
                                    <CardDescription>AI reasoning time statistics</CardDescription>
                                </CardHeader>
                                <CardContent className="space-y-4">
                                    {thinkingStats && (
                                        <>
                                            <div className="grid grid-cols-2 gap-4">
                                                <div>
                                                    <p className="text-xs text-muted-foreground">Total Time</p>
                                                    <p className="text-xl font-semibold">
                                                        {formatDuration(thinkingStats.totalTime)}
                                                    </p>
                                                </div>
                                                <div>
                                                    <p className="text-xs text-muted-foreground">Average</p>
                                                    <p className="text-xl font-semibold">
                                                        {formatDuration(thinkingStats.avgTime)}
                                                    </p>
                                                </div>
                                                <div>
                                                    <p className="text-xs text-muted-foreground">Longest</p>
                                                    <p className="text-xl font-semibold">
                                                        {formatDuration(thinkingStats.maxTime)}
                                                    </p>
                                                </div>
                                                <div>
                                                    <p className="text-xs text-muted-foreground">Conversations</p>
                                                    <p className="text-xl font-semibold">
                                                        {thinkingStats.conversationsWithThinking}
                                                    </p>
                                                </div>
                                            </div>
                                            <ChartContainer config={thinkingChartConfig} className="min-h-[120px] w-full">
                                                <BarChart accessibilityLayer data={thinkingStats.distribution}>
                                                    <XAxis dataKey="range" tick={{ fontSize: 10 }} />
                                                    <YAxis hide />
                                                    <ChartTooltip content={<ChartTooltipContent />} />
                                                    <Bar dataKey="count" fill="var(--color-count)" radius={[4, 4, 0, 0]} />
                                                </BarChart>
                                            </ChartContainer>
                                        </>
                                    )}
                                </CardContent>
                            </Card>

                            {/* Feature Breakdown */}
                            <Card>
                                <CardHeader>
                                    <CardTitle>Feature Breakdown</CardTitle>
                                    <CardDescription>Conversations using each feature</CardDescription>
                                </CardHeader>
                                <CardContent className="space-y-4">
                                    <FeatureItem
                                        icon={Globe}
                                        label="Web Search"
                                        count={statistics.featureUsage.webSearch}
                                        total={statistics.totalConversations}
                                        color="text-blue-500"
                                    />
                                    <FeatureItem
                                        icon={Code}
                                        label="Code Execution"
                                        count={statistics.featureUsage.codeExecution}
                                        total={statistics.totalConversations}
                                        color="text-green-500"
                                    />
                                    <FeatureItem
                                        icon={Brain}
                                        label="Extended Thinking"
                                        count={statistics.featureUsage.thinking}
                                        total={statistics.totalConversations}
                                        color="text-purple-500"
                                    />
                                </CardContent>
                            </Card>
                        </div>
                    </TabsContent>

                    {/* Content Tab */}
                    <TabsContent value="content" className="space-y-6">
                        <div className="grid md:grid-cols-2 gap-6">
                            {/* Message Length Distribution */}
                            <Card>
                                <CardHeader>
                                    <CardTitle className="flex items-center gap-2">
                                        <FileText className="h-5 w-5" />
                                        Message Length Distribution
                                    </CardTitle>
                                    <CardDescription>Words per message by role</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    {lengthDist && (
                                        <ChartContainer config={messageLengthConfig} className="min-h-[300px] w-full">
                                            <BarChart
                                                accessibilityLayer
                                                data={lengthDist.userMessages.map((u, i) => ({
                                                    range: u.range,
                                                    user: u.count,
                                                    assistant: lengthDist.assistantMessages[i]?.count || 0
                                                }))}
                                            >
                                                <CartesianGrid strokeDasharray="3 3" />
                                                <XAxis dataKey="range" />
                                                <YAxis />
                                                <ChartTooltip content={<ChartTooltipContent />} />
                                                <ChartLegend content={<ChartLegendContent />} />
                                                <Bar dataKey="user" name="Your Messages" fill="var(--color-user)" />
                                                <Bar dataKey="assistant" name="AI Responses" fill="var(--color-assistant)" />
                                            </BarChart>
                                        </ChartContainer>
                                    )}
                                </CardContent>
                            </Card>

                            {/* Top Words */}
                            <Card>
                                <CardHeader>
                                    <CardTitle className="flex items-center gap-2">
                                        <Hash className="h-5 w-5" />
                                        Top Words
                                    </CardTitle>
                                    <CardDescription>Most frequently used words</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <div className="flex flex-wrap gap-2">
                                        {statistics.topWords.slice(0, 30).map(({ word, count }) => (
                                            <Badge
                                                key={word}
                                                variant="secondary"
                                                className="text-xs"
                                                style={{
                                                    fontSize: `${Math.min(1 + count / statistics.topWords[0].count * 0.5, 1.5)}rem`
                                                }}
                                            >
                                                {word}
                                            </Badge>
                                        ))}
                                    </div>
                                </CardContent>
                            </Card>
                        </div>
                    </TabsContent>
                </Tabs>
            </div>
        </ScrollArea>
    );
}

// Stat Card Component
interface StatCardProps {
    title: string;
    value: string;
    icon: React.ElementType;
    color: string;
    subtext?: string;
}

const StatCard = memo(function StatCard({ title, value, icon: Icon, color, subtext }: StatCardProps) {
    return (
        <Card>
            <CardContent>
                <div className="flex items-center justify-between">
                    <Icon className={cn('h-5 w-5', color)} />
                </div>
                <div className="mt-3">
                    <p className="text-2xl font-bold">{value}</p>
                    <p className="text-xs text-muted-foreground">{title}</p>
                    {subtext && <p className="text-xs text-muted-foreground mt-1">{subtext}</p>}
                </div>
            </CardContent>
        </Card>
    );
});

// Feature Item Component
interface FeatureItemProps {
    icon: React.ElementType;
    label: string;
    count: number;
    total: number;
    color: string;
}

const FeatureItem = memo(function FeatureItem({ icon: Icon, label, count, total, color }: FeatureItemProps) {
    const percentage = total > 0 ? (count / total) * 100 : 0;

    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <Icon className={cn('h-4 w-4', color)} />
                    <span className="text-sm">{label}</span>
                </div>
                <span className="text-sm text-muted-foreground">
                    {count} ({percentage.toFixed(1)}%)
                </span>
            </div>
            <Progress value={percentage} className="h-1.5" />
        </div>
    );
});

// Activity Heatmap Component
interface ActivityHeatmapProps {
    data: { day: number; hour: number; count: number }[];
    maxCount: number;
}

const ActivityHeatmap = memo(function ActivityHeatmap({ data, maxCount }: ActivityHeatmapProps) {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const hours = Array.from({ length: 24 }, (_, i) => i);

    const getColor = (count: number) => {
        if (count === 0) return 'bg-muted';
        const intensity = Math.min(count / maxCount, 1);
        if (intensity < 0.25) return 'bg-green-200 dark:bg-green-900';
        if (intensity < 0.5) return 'bg-green-400 dark:bg-green-700';
        if (intensity < 0.75) return 'bg-green-600 dark:bg-green-500';
        return 'bg-green-800 dark:bg-green-300';
    };

    return (
        <div className="space-y-1">
            <div className="flex gap-1">
                <div className="w-8" />
                {hours.filter((_, i) => i % 3 === 0).map(h => (
                    <div key={h} className="flex-1 text-[10px] text-muted-foreground text-center">
                        {h}
                    </div>
                ))}
            </div>
            {days.map((day, dayIndex) => (
                <div key={day} className="flex gap-1 items-center">
                    <div className="w-8 text-[10px] text-muted-foreground">{day}</div>
                    {hours.map(hour => {
                        const cell = data.find(d => d.day === dayIndex && d.hour === hour);
                        const count = cell?.count || 0;
                        return (
                            <div
                                key={hour}
                                className={cn(
                                    'flex-1 aspect-square rounded-sm transition-colors',
                                    getColor(count)
                                )}
                                title={`${day} ${hour}:00 - ${count} conversations`}
                            />
                        );
                    })}
                </div>
            ))}
        </div>
    );
});
