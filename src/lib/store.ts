// Zustand Store for Global State Management

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Conversation, ConversationFilter, ConversationStats } from '@/types/chatgpt';
import type { StoredConversation } from './database';
import type { ConversationTree } from './treeBuilder';

export type AppView = 'home' | 'conversations' | 'analytics' | 'search';
export type ConversationView = 'list' | 'chat' | 'tree' | 'data';

interface AppState {
    // App view state
    currentView: AppView;
    setCurrentView: (view: AppView) => void;

    // Conversation view state
    conversationView: ConversationView;
    setConversationView: (view: ConversationView) => void;

    // Data loading state
    isLoading: boolean;
    loadingProgress: number;
    loadingPhase: string;
    setLoadingState: (isLoading: boolean, progress?: number, phase?: string) => void;

    // Data availability
    hasData: boolean;
    setHasData: (hasData: boolean) => void;

    // Selected conversation
    selectedConversationId: string | null;
    selectedConversation: Conversation | null;
    conversationTree: ConversationTree | null;
    currentPath: string[];
    setSelectedConversation: (id: string | null, conversation?: Conversation | null, tree?: ConversationTree | null) => void;
    setCurrentPath: (path: string[]) => void;

    // Conversation list
    conversations: StoredConversation[];
    setConversations: (conversations: StoredConversation[]) => void;

    // Filters
    filter: ConversationFilter;
    setFilter: (filter: Partial<ConversationFilter>) => void;
    resetFilter: () => void;

    // Statistics cache
    statistics: ConversationStats | null;
    setStatistics: (stats: ConversationStats | null) => void;

    // UI preferences
    sidebarCollapsed: boolean;
    setSidebarCollapsed: (collapsed: boolean) => void;
    showSystemMessages: boolean;
    setShowSystemMessages: (show: boolean) => void;
    expandAllThinking: boolean;
    setExpandAllThinking: (expand: boolean) => void;
    collapseAgenticMessages: boolean;
    setCollapseAgenticMessages: (collapse: boolean) => void;
    gitGraphOpen: boolean;
    setGitGraphOpen: (open: boolean) => void;
}

const defaultFilter: ConversationFilter = {
    search: '',
    model: [],
    dateRange: [null, null],
    hasThinking: null,
    hasWebSearch: null,
    hasCodeExecution: null,
    isArchived: null,
    isStarred: null,
    sortBy: 'date',
    sortOrder: 'desc'
};

export const useAppStore = create<AppState>()(
    persist(
        (set) => ({
            // App view state
            currentView: 'home',
            setCurrentView: (view) => set({ currentView: view }),

            // Conversation view state
            conversationView: 'chat',
            setConversationView: (view) => set({ conversationView: view }),

            // Data loading state
            isLoading: false,
            loadingProgress: 0,
            loadingPhase: '',
            setLoadingState: (isLoading, progress = 0, phase = '') =>
                set({ isLoading, loadingProgress: progress, loadingPhase: phase }),

            // Data availability
            hasData: false,
            setHasData: (hasData) => set({ hasData }),

            // Selected conversation
            selectedConversationId: null,
            selectedConversation: null,
            conversationTree: null,
            currentPath: [],
            setSelectedConversation: (id, conversation = null, tree = null) =>
                set({
                    selectedConversationId: id,
                    selectedConversation: conversation,
                    conversationTree: tree,
                    currentPath: tree?.currentPath || []
                }),
            setCurrentPath: (path) => set({ currentPath: path }),

            // Conversation list
            conversations: [],
            setConversations: (conversations) => set({ conversations }),

            // Filters
            filter: defaultFilter,
            setFilter: (filterUpdate) =>
                set((state) => ({
                    filter: { ...state.filter, ...filterUpdate }
                })),
            resetFilter: () => set({ filter: defaultFilter }),

            // Statistics cache
            statistics: null,
            setStatistics: (stats) => set({ statistics: stats }),

            // UI preferences (persisted)
            sidebarCollapsed: false,
            setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
            showSystemMessages: false,
            setShowSystemMessages: (show) => set({ showSystemMessages: show }),
            expandAllThinking: false,
            setExpandAllThinking: (expand) => set({ expandAllThinking: expand }),
            collapseAgenticMessages: true,
            setCollapseAgenticMessages: (collapse) => set({ collapseAgenticMessages: collapse }),
            gitGraphOpen: true,
            setGitGraphOpen: (open) => set({ gitGraphOpen: open })
        }),
        {
            name: 'chatgpt-viewer-settings',
            partialize: (state) => ({
                sidebarCollapsed: state.sidebarCollapsed,
                showSystemMessages: state.showSystemMessages,
                expandAllThinking: state.expandAllThinking,
                collapseAgenticMessages: state.collapseAgenticMessages,
                gitGraphOpen: state.gitGraphOpen
            })
        }
    )
);

// Selectors for common data access patterns
export const useCurrentView = () => useAppStore((state) => state.currentView);
export const useIsLoading = () => useAppStore((state) => state.isLoading);
export const useHasData = () => useAppStore((state) => state.hasData);
export const useSelectedConversation = () => useAppStore((state) => state.selectedConversation);
export const useConversationTree = () => useAppStore((state) => state.conversationTree);
export const useFilter = () => useAppStore((state) => state.filter);
export const useStatistics = () => useAppStore((state) => state.statistics);
