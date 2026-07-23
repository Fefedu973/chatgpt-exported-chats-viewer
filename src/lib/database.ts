// IndexedDB Database Layer using Dexie
// Optimized for large datasets (200MB+)

import Dexie, { type Table } from 'dexie';
import type { Conversation, Message } from '@/types/chatgpt';

export interface StoredConversation {
    id: string;
    title: string;
    createTime: number;
    updateTime: number;
    model: string;
    gizmoId: string | null;
    isArchived: boolean;
    isStarred: boolean;
    messageCount: number;
    userMessageCount: number;
    assistantMessageCount: number;
    wordCount: number;
    branchCount: number;
    maxDepth: number;
    hasThinking: boolean;
    thinkingDuration: number;
    hasWebSearch: boolean;
    hasCodeExecution: boolean;
    // Store raw data compressed for full access
    rawData: string; // JSON string of full conversation
}

export interface StoredMessage {
    id: string;
    conversationId: string;
    role: string;
    content: string;
    createTime: number | null;
    model: string | null;
    parentId: string | null;
    hasChildren: boolean;
    contentType: string;
    wordCount: number;
}

export interface AppSettings {
    id: string;
    lastImportDate: number | null;
    totalConversations: number;
    totalMessages: number;
    dataVersion: number;
}

class ChatGPTDatabase extends Dexie {
    conversations!: Table<StoredConversation, string>;
    messages!: Table<StoredMessage, string>;
    settings!: Table<AppSettings, string>;

    constructor() {
        super('ChatGPTViewerDB');

        this.version(1).stores({
            conversations: 'id, title, createTime, updateTime, model, gizmoId, isArchived, isStarred, messageCount, wordCount, hasThinking, hasWebSearch',
            messages: 'id, conversationId, role, createTime, model, contentType, [conversationId+createTime]',
            settings: 'id'
        });
    }
}

export const db = new ChatGPTDatabase();

// Helper to extract text content from message
export function extractMessageText(message: Message): string {
    const content = message.content;

    if (!content) return '';

    switch (content.content_type) {
        case 'text':
        case 'multimodal_text':
            return (content.parts || [])
                .map(p => {
                    if (typeof p === 'string') return p;
                    if (p && typeof p === 'object' && 'content_type' in p && p.content_type === 'audio_transcription' && 'text' in p) {
                        return (p as { text: string }).text;
                    }
                    return '';
                })
                .filter(t => t.length > 0)
                .join('\n');
        case 'code':
            return content.text || '';
        case 'thoughts':
            return content.thoughts?.map(t => t.content).join('\n') || '';
        case 'reasoning_recap':
            return content.recap || '';
        case 'execution_output':
            return content.text || '';
        case 'tether_browsing_display':
            return content.result || '';
        case 'tether_quote':
            return `${content.title}: ${content.text}`;
        default:
            return '';
    }
}

// Count words in text
export function countWords(text: string): number {
    return text.trim().split(/\s+/).filter(w => w.length > 0).length;
}

// Parse conversation to stored format
export function parseConversationForStorage(conv: Conversation): StoredConversation {
    const messages = Object.values(conv.mapping)
        .filter(node => node.message !== null)
        .map(node => node.message!);

    const userMessages = messages.filter(m => m.author.role === 'user');
    const assistantMessages = messages.filter(m => m.author.role === 'assistant');

    let totalWordCount = 0;
    let hasThinking = false;
    let thinkingDuration = 0;
    let hasWebSearch = false;
    let hasCodeExecution = false;

    for (const msg of messages) {
        totalWordCount += countWords(extractMessageText(msg));

        if (msg.content.content_type === 'thoughts') {
            hasThinking = true;
        }
        if (msg.metadata?.finished_duration_sec) {
            thinkingDuration += msg.metadata.finished_duration_sec;
        }
        if (msg.metadata?.search_result_groups?.length || msg.metadata?.search_queries?.length) {
            hasWebSearch = true;
        }
        if (msg.author.role === 'tool' && msg.author.name?.includes('python')) {
            hasCodeExecution = true;
        }
        if (msg.content.content_type === 'execution_output') {
            hasCodeExecution = true;
        }
    }

    // Calculate branch count (nodes with multiple children)
    const branchCount = Object.values(conv.mapping)
        .filter(node => node.children.length > 1).length;

    // Calculate max depth
    let maxDepth = 0;
    const calculateDepth = (nodeId: string, depth: number): void => {
        maxDepth = Math.max(maxDepth, depth);
        const node = conv.mapping[nodeId];
        if (node) {
            for (const childId of node.children) {
                calculateDepth(childId, depth + 1);
            }
        }
    };

    const rootNode = Object.values(conv.mapping).find(n => n.parent === null);
    if (rootNode) {
        calculateDepth(rootNode.id, 0);
    }

    return {
        id: conv.id || conv.conversation_id || crypto.randomUUID(),
        title: conv.title || 'Untitled',
        createTime: conv.create_time * 1000,
        updateTime: conv.update_time * 1000,
        model: conv.default_model_slug || 'unknown',
        gizmoId: conv.gizmo_id,
        isArchived: conv.is_archived || false,
        isStarred: conv.is_starred || false,
        messageCount: messages.length,
        userMessageCount: userMessages.length,
        assistantMessageCount: assistantMessages.length,
        wordCount: totalWordCount,
        branchCount,
        maxDepth,
        hasThinking,
        thinkingDuration,
        hasWebSearch,
        hasCodeExecution,
        rawData: JSON.stringify(conv)
    };
}

// Parse messages for storage (for search indexing)
export function parseMessagesForStorage(conv: Conversation): StoredMessage[] {
    const conversationId = conv.id || conv.conversation_id || '';

    return Object.values(conv.mapping)
        .filter(node => node.message !== null)
        .map(node => {
            const msg = node.message!;
            const text = extractMessageText(msg);

            return {
                id: `${conversationId}_${msg.id}`,
                conversationId,
                role: msg.author.role,
                content: text,
                createTime: msg.create_time ? msg.create_time * 1000 : null,
                model: msg.metadata?.model_slug || null,
                parentId: node.parent,
                hasChildren: node.children.length > 0,
                contentType: msg.content.content_type,
                wordCount: countWords(text)
            };
        });
}

// Import conversations to database
export async function importConversations(
    conversations: Conversation[],
    onProgress?: (current: number, total: number) => void
): Promise<void> {
    const BATCH_SIZE = 50;

    // Clear existing data
    await db.conversations.clear();
    await db.messages.clear();

    for (let i = 0; i < conversations.length; i += BATCH_SIZE) {
        const batch = conversations.slice(i, i + BATCH_SIZE);

        const storedConversations = batch.map(parseConversationForStorage);
        const storedMessages = batch.flatMap(parseMessagesForStorage);

        await db.transaction('rw', db.conversations, db.messages, async () => {
            await db.conversations.bulkPut(storedConversations);
            await db.messages.bulkPut(storedMessages);
        });

        onProgress?.(Math.min(i + BATCH_SIZE, conversations.length), conversations.length);
    }

    // Update settings
    await db.settings.put({
        id: 'main',
        lastImportDate: Date.now(),
        totalConversations: conversations.length,
        totalMessages: await db.messages.count(),
        dataVersion: 1
    });
}

// Get parsed conversation with full data
export async function getFullConversation(id: string): Promise<Conversation | null> {
    const stored = await db.conversations.get(id);
    if (!stored) return null;

    return JSON.parse(stored.rawData) as Conversation;
}

// Search messages
export async function searchMessages(query: string, limit = 100): Promise<StoredMessage[]> {
    const lowerQuery = query.toLowerCase();

    return db.messages
        .filter(msg => msg.content.toLowerCase().includes(lowerQuery))
        .limit(limit)
        .toArray();
}

// Get conversation list with filters
export async function getConversationList(
    options: {
        search?: string;
        models?: string[];
        startDate?: number;
        endDate?: number;
        hasThinking?: boolean;
        hasWebSearch?: boolean;
        isArchived?: boolean;
        isStarred?: boolean;
        sortBy?: 'createTime' | 'updateTime' | 'messageCount' | 'wordCount' | 'title';
        sortOrder?: 'asc' | 'desc';
        offset?: number;
        limit?: number;
    } = {}
): Promise<StoredConversation[]> {
    const collection = db.conversations.toCollection();

    // Apply filters using filter() for complex conditions
    let results = await collection.toArray();

    if (options.search) {
        const lowerSearch = options.search.toLowerCase();
        results = results.filter(c => c.title.toLowerCase().includes(lowerSearch));
    }

    if (options.models?.length) {
        results = results.filter(c => options.models!.includes(c.model));
    }

    if (options.startDate) {
        results = results.filter(c => c.createTime >= options.startDate!);
    }

    if (options.endDate) {
        results = results.filter(c => c.createTime <= options.endDate!);
    }

    if (options.hasThinking !== undefined) {
        results = results.filter(c => c.hasThinking === options.hasThinking);
    }

    if (options.hasWebSearch !== undefined) {
        results = results.filter(c => c.hasWebSearch === options.hasWebSearch);
    }

    if (options.isArchived !== undefined) {
        results = results.filter(c => c.isArchived === options.isArchived);
    }

    if (options.isStarred !== undefined) {
        results = results.filter(c => c.isStarred === options.isStarred);
    }

    // Sort
    const sortBy = options.sortBy || 'createTime';
    const sortOrder = options.sortOrder || 'desc';

    results.sort((a, b) => {
        let comparison = 0;
        if (sortBy === 'title') {
            comparison = a.title.localeCompare(b.title);
        } else {
            comparison = (a[sortBy] as number) - (b[sortBy] as number);
        }
        return sortOrder === 'desc' ? -comparison : comparison;
    });

    // Paginate
    const offset = options.offset || 0;
    const limit = options.limit || results.length;

    return results.slice(offset, offset + limit);
}

// Get unique models
export async function getUniqueModels(): Promise<string[]> {
    const conversations = await db.conversations.toArray();
    const models = new Set(conversations.map(c => c.model));
    return Array.from(models).sort();
}

// Get database stats
export async function getDatabaseStats(): Promise<{
    conversationCount: number;
    messageCount: number;
    lastImportDate: number | null;
}> {
    const settings = await db.settings.get('main');

    return {
        conversationCount: settings?.totalConversations || 0,
        messageCount: settings?.totalMessages || 0,
        lastImportDate: settings?.lastImportDate || null
    };
}

// Clear all data
export async function clearDatabase(): Promise<void> {
    await db.conversations.clear();
    await db.messages.clear();
    await db.settings.clear();
}

// Check if data exists
export async function hasData(): Promise<boolean> {
    const count = await db.conversations.count();
    return count > 0;
}
