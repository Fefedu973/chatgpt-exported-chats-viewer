// Analytics Engine
// Comprehensive statistics and analytics for ChatGPT conversations

import { db } from './database';
import type { ConversationStats } from '@/types/chatgpt';

// Simple cache for expensive calculations
interface CacheEntry<T> {
    value: T;
    timestamp: number;
    conversationCount: number;
}

const analyticsCache = {
    fullStatistics: null as CacheEntry<ConversationStats> | null,
    heatmap: null as CacheEntry<{ data: { day: number; hour: number; count: number }[]; maxCount: number }> | null,
    timeline: null as CacheEntry<{ dates: string[]; counts: number[]; cumulativeCounts: number[] }> | null,
    modelOverTime: null as CacheEntry<{ dates: string[]; series: { model: string; data: number[] }[] }> | null,
    lengthDistribution: null as CacheEntry<{ userMessages: { range: string; count: number }[]; assistantMessages: { range: string; count: number }[] }> | null,
    thinkingStats: null as CacheEntry<{ totalTime: number; avgTime: number; maxTime: number; distribution: { range: string; count: number }[]; conversationsWithThinking: number }> | null
};

// Cache duration in ms (5 minutes)
const CACHE_DURATION = 5 * 60 * 1000;

// Check if cache is valid
async function isCacheValid<T>(cache: CacheEntry<T> | null): Promise<boolean> {
    if (!cache) return false;
    if (Date.now() - cache.timestamp > CACHE_DURATION) return false;

    // Also invalidate if conversation count changed
    const currentCount = await db.conversations.count();
    return cache.conversationCount === currentCount;
}

// Clear all analytics caches (call this after data import)
export function clearAnalyticsCache(): void {
    analyticsCache.fullStatistics = null;
    analyticsCache.heatmap = null;
    analyticsCache.timeline = null;
    analyticsCache.modelOverTime = null;
    analyticsCache.lengthDistribution = null;
    analyticsCache.thinkingStats = null;
}

// Calculate comprehensive statistics
export async function calculateFullStatistics(): Promise<ConversationStats> {
    // Check cache first
    if (await isCacheValid(analyticsCache.fullStatistics)) {
        return analyticsCache.fullStatistics!.value;
    }

    const conversations = await db.conversations.toArray();
    const messages = await db.messages.toArray();

    // Basic counts
    const totalConversations = conversations.length;
    const totalMessages = messages.length;
    const totalUserMessages = messages.filter(m => m.role === 'user').length;
    const totalAssistantMessages = messages.filter(m => m.role === 'assistant').length;

    // Word and character counts
    const totalWords = messages.reduce((sum, m) => sum + m.wordCount, 0);
    const totalCharacters = messages.reduce((sum, m) => sum + m.content.length, 0);

    // Averages
    const avgMessagesPerConversation = totalConversations > 0
        ? totalMessages / totalConversations
        : 0;
    const avgWordsPerMessage = totalMessages > 0
        ? totalWords / totalMessages
        : 0;

    // Thinking time
    const totalThinkingTime = conversations.reduce((sum, c) => sum + c.thinkingDuration, 0);

    // Model usage
    const modelsUsed: Record<string, number> = {};
    for (const conv of conversations) {
        modelsUsed[conv.model] = (modelsUsed[conv.model] || 0) + 1;
    }

    // Gizmo (Custom GPT) usage
    const gizmoUsage: Record<string, number> = {};
    for (const conv of conversations) {
        if (conv.gizmoId) {
            gizmoUsage[conv.gizmoId] = (gizmoUsage[conv.gizmoId] || 0) + 1;
        }
    }

    // Hourly activity (0-23)
    const hourlyActivity = new Array(24).fill(0);
    for (const conv of conversations) {
        const hour = new Date(conv.createTime).getHours();
        hourlyActivity[hour]++;
    }

    // Daily activity
    const dailyActivity: Record<string, number> = {};
    for (const conv of conversations) {
        const date = new Date(conv.createTime).toISOString().split('T')[0];
        dailyActivity[date] = (dailyActivity[date] || 0) + 1;
    }

    // Monthly activity
    const monthlyActivity: Record<string, number> = {};
    for (const conv of conversations) {
        const month = new Date(conv.createTime).toISOString().slice(0, 7);
        monthlyActivity[month] = (monthlyActivity[month] || 0) + 1;
    }

    // Conversation length distribution
    const lengthRanges = [
        { range: '1-5', min: 1, max: 5 },
        { range: '6-10', min: 6, max: 10 },
        { range: '11-20', min: 11, max: 20 },
        { range: '21-50', min: 21, max: 50 },
        { range: '51-100', min: 51, max: 100 },
        { range: '100+', min: 101, max: Infinity }
    ];

    const conversationsByLength = lengthRanges.map(({ range, min, max }) => ({
        range,
        count: conversations.filter(c => c.messageCount >= min && c.messageCount <= max).length
    }));

    // Top words (excluding common words)
    const wordCounts = new Map<string, number>();
    const stopWords = new Set([
        'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
        'of', 'with', 'by', 'from', 'is', 'are', 'was', 'were', 'be', 'been',
        'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would',
        'could', 'should', 'may', 'might', 'must', 'shall', 'can', 'need',
        'it', 'its', 'this', 'that', 'these', 'those', 'i', 'you', 'he', 'she',
        'we', 'they', 'what', 'which', 'who', 'whom', 'where', 'when', 'why',
        'how', 'if', 'then', 'else', 'so', 'as', 'not', 'no', 'yes', 'my',
        'your', 'our', 'their', 'me', 'him', 'her', 'us', 'them', 'am', 'just',
        'also', 'very', 'too', 'only', 'now', 'here', 'there', 'up', 'down',
        'out', 'about', 'into', 'over', 'after', 'before', 'between', 'under',
        'again', 'further', 'once', 'more', 'most', 'other', 'some', 'such',
        'each', 'few', 'all', 'both', 'any', 'own', 'same', 'than', 'because'
    ]);

    // Sample messages for word analysis (limit to prevent memory issues)
    const sampleMessages = messages.slice(0, 10000);
    for (const msg of sampleMessages) {
        const words = msg.content.toLowerCase().match(/\b[a-z]{3,}\b/g) || [];
        for (const word of words) {
            if (!stopWords.has(word)) {
                wordCounts.set(word, (wordCounts.get(word) || 0) + 1);
            }
        }
    }

    const topWords = Array.from(wordCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 50)
        .map(([word, count]) => ({ word, count }));

    // Feature usage
    const featureUsage = {
        webSearch: conversations.filter(c => c.hasWebSearch).length,
        codeExecution: conversations.filter(c => c.hasCodeExecution).length,
        thinking: conversations.filter(c => c.hasThinking).length,
        imageGeneration: 0, // Would need to check for DALL-E usage
        fileUpload: 0 // Would need message-level attachment check
    };

    const result: ConversationStats = {
        totalConversations,
        totalMessages,
        totalUserMessages,
        totalAssistantMessages,
        totalWords,
        totalCharacters,
        avgMessagesPerConversation,
        avgWordsPerMessage,
        totalThinkingTime,
        modelsUsed,
        gizmoUsage,
        hourlyActivity,
        dailyActivity,
        monthlyActivity,
        conversationsByLength,
        topWords,
        featureUsage
    };

    // Cache the result
    analyticsCache.fullStatistics = {
        value: result,
        timestamp: Date.now(),
        conversationCount: conversations.length
    };

    return result;
}

// Get activity heatmap data (day of week x hour)
export async function getActivityHeatmap(): Promise<{
    data: { day: number; hour: number; count: number }[];
    maxCount: number;
}> {
    // Check cache first
    if (await isCacheValid(analyticsCache.heatmap)) {
        return analyticsCache.heatmap!.value;
    }

    const conversations = await db.conversations.toArray();

    const heatmap = new Map<string, number>();

    for (const conv of conversations) {
        const date = new Date(conv.createTime);
        const day = date.getDay(); // 0-6 (Sunday-Saturday)
        const hour = date.getHours(); // 0-23
        const key = `${day}-${hour}`;
        heatmap.set(key, (heatmap.get(key) || 0) + 1);
    }

    const data: { day: number; hour: number; count: number }[] = [];
    let maxCount = 0;

    for (let day = 0; day < 7; day++) {
        for (let hour = 0; hour < 24; hour++) {
            const count = heatmap.get(`${day}-${hour}`) || 0;
            maxCount = Math.max(maxCount, count);
            data.push({ day, hour, count });
        }
    }

    const result = { data, maxCount };

    // Cache the result
    analyticsCache.heatmap = {
        value: result,
        timestamp: Date.now(),
        conversationCount: conversations.length
    };

    return result;
}

// Get conversation timeline data
export async function getConversationTimeline(): Promise<{
    dates: string[];
    counts: number[];
    cumulativeCounts: number[];
}> {
    // Check cache first
    if (await isCacheValid(analyticsCache.timeline)) {
        return analyticsCache.timeline!.value;
    }

    const conversations = await db.conversations.toArray();

    // Group by date
    const dateCounts = new Map<string, number>();
    for (const conv of conversations) {
        const date = new Date(conv.createTime).toISOString().split('T')[0];
        dateCounts.set(date, (dateCounts.get(date) || 0) + 1);
    }

    // Sort by date
    const sortedDates = Array.from(dateCounts.keys()).sort();
    const counts = sortedDates.map(d => dateCounts.get(d) || 0);

    // Calculate cumulative
    const cumulativeCounts: number[] = [];
    let cumulative = 0;
    for (const count of counts) {
        cumulative += count;
        cumulativeCounts.push(cumulative);
    }

    const result = { dates: sortedDates, counts, cumulativeCounts };

    // Cache the result
    analyticsCache.timeline = {
        value: result,
        timestamp: Date.now(),
        conversationCount: conversations.length
    };

    return result;
}

// Get model usage over time
export async function getModelUsageOverTime(): Promise<{
    dates: string[];
    series: { model: string; data: number[] }[];
}> {
    // Check cache first
    if (await isCacheValid(analyticsCache.modelOverTime)) {
        return analyticsCache.modelOverTime!.value;
    }

    const conversations = await db.conversations.toArray();

    // Group by month and model
    const monthModelCounts = new Map<string, Map<string, number>>();
    const allModels = new Set<string>();

    for (const conv of conversations) {
        const month = new Date(conv.createTime).toISOString().slice(0, 7);
        allModels.add(conv.model);

        if (!monthModelCounts.has(month)) {
            monthModelCounts.set(month, new Map());
        }
        const modelMap = monthModelCounts.get(month)!;
        modelMap.set(conv.model, (modelMap.get(conv.model) || 0) + 1);
    }

    const sortedMonths = Array.from(monthModelCounts.keys()).sort();
    const modelArray = Array.from(allModels).sort();

    const series = modelArray.map(model => ({
        model,
        data: sortedMonths.map(month => monthModelCounts.get(month)?.get(model) || 0)
    }));

    const result = { dates: sortedMonths, series };

    // Cache the result
    analyticsCache.modelOverTime = {
        value: result,
        timestamp: Date.now(),
        conversationCount: conversations.length
    };

    return result;
}

// Get message length distribution
export async function getMessageLengthDistribution(): Promise<{
    userMessages: { range: string; count: number }[];
    assistantMessages: { range: string; count: number }[];
}> {
    // Check cache first
    if (await isCacheValid(analyticsCache.lengthDistribution)) {
        return analyticsCache.lengthDistribution!.value;
    }

    const messages = await db.messages.toArray();

    const ranges = [
        { range: '0-50', min: 0, max: 50 },
        { range: '51-100', min: 51, max: 100 },
        { range: '101-200', min: 101, max: 200 },
        { range: '201-500', min: 201, max: 500 },
        { range: '501-1000', min: 501, max: 1000 },
        { range: '1000+', min: 1001, max: Infinity }
    ];

    const userMessages = messages.filter(m => m.role === 'user');
    const assistantMessages = messages.filter(m => m.role === 'assistant');

    const userDist = ranges.map(({ range, min, max }) => ({
        range,
        count: userMessages.filter(m => m.wordCount >= min && m.wordCount <= max).length
    }));

    const assistantDist = ranges.map(({ range, min, max }) => ({
        range,
        count: assistantMessages.filter(m => m.wordCount >= min && m.wordCount <= max).length
    }));

    const result = { userMessages: userDist, assistantMessages: assistantDist };

    // Cache the result
    const convCount = await db.conversations.count();
    analyticsCache.lengthDistribution = {
        value: result,
        timestamp: Date.now(),
        conversationCount: convCount
    };

    return result;
}

// Get thinking time statistics
export async function getThinkingTimeStats(): Promise<{
    totalTime: number;
    avgTime: number;
    maxTime: number;
    distribution: { range: string; count: number }[];
    conversationsWithThinking: number;
}> {
    // Check cache first
    if (await isCacheValid(analyticsCache.thinkingStats)) {
        return analyticsCache.thinkingStats!.value;
    }

    const conversations = await db.conversations.toArray();
    const withThinking = conversations.filter(c => c.hasThinking && c.thinkingDuration > 0);

    const times = withThinking.map(c => c.thinkingDuration);
    const totalTime = times.reduce((sum, t) => sum + t, 0);
    const avgTime = times.length > 0 ? totalTime / times.length : 0;
    const maxTime = times.length > 0 ? Math.max(...times) : 0;

    const ranges = [
        { range: '0-30s', min: 0, max: 30 },
        { range: '30s-1m', min: 30, max: 60 },
        { range: '1-2m', min: 60, max: 120 },
        { range: '2-5m', min: 120, max: 300 },
        { range: '5m+', min: 300, max: Infinity }
    ];

    const distribution = ranges.map(({ range, min, max }) => ({
        range,
        count: times.filter(t => t >= min && t < max).length
    }));

    const result = {
        totalTime,
        avgTime,
        maxTime,
        distribution,
        conversationsWithThinking: withThinking.length
    };

    // Cache the result
    analyticsCache.thinkingStats = {
        value: result,
        timestamp: Date.now(),
        conversationCount: conversations.length
    };

    return result;
}

// Get response time patterns (time between user message and assistant response)
export async function getResponsePatterns(): Promise<{
    avgResponseTime: number;
    hourlyAvgResponseTime: number[];
}> {
    // This would require more granular message-level timestamp analysis
    // For now, return placeholder data
    return {
        avgResponseTime: 0,
        hourlyAvgResponseTime: new Array(24).fill(0)
    };
}

// Format duration in human readable form
export function formatDuration(seconds: number): string {
    if (seconds < 60) {
        return `${Math.round(seconds)}s`;
    } else if (seconds < 3600) {
        const minutes = Math.floor(seconds / 60);
        const secs = Math.round(seconds % 60);
        return `${minutes}m ${secs}s`;
    } else {
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.round((seconds % 3600) / 60);
        return `${hours}h ${minutes}m`;
    }
}

// Format large numbers
export function formatNumber(num: number): string {
    if (num >= 1000000) {
        return `${(num / 1000000).toFixed(1)}M`;
    } else if (num >= 1000) {
        return `${(num / 1000).toFixed(1)}K`;
    }
    return num.toLocaleString();
}
