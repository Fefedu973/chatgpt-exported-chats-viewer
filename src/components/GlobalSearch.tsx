// Global Search Component with Full-Text Search

import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { format } from 'date-fns';
import Fuse from 'fuse.js';
import {
    X,
    MessageSquare,
    User,
    Bot,
    ArrowRight,
    Loader2,
    FileText,
    Search
} from 'lucide-react';
import {
    Dialog,
    DialogContent
} from '@/components/ui/dialog';
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList
} from '@/components/ui/command';
import { Badge } from '@/components/ui/badge';
import { db, type StoredMessage, type StoredConversation } from '@/lib/database';
import { useAppStore } from '@/lib/store';

interface GlobalSearchProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSelectConversation: (id: string) => void;
}

interface SearchResult {
    type: 'conversation' | 'message';
    conversationId: string;
    conversationTitle: string;
    messageId?: string;
    content: string;
    role?: string;
    timestamp?: number;
    model?: string;
    matchedText?: string;
}

export function GlobalSearch({ open, onOpenChange, onSelectConversation }: GlobalSearchProps) {
    const [query, setQuery] = useState('');
    const [debouncedQuery, setDebouncedQuery] = useState('');
    const [results, setResults] = useState<SearchResult[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [isInitializing, setIsInitializing] = useState(false);
    const [conversations, setConversations] = useState<StoredConversation[]>([]);
    const [conversationFuse, setConversationFuse] = useState<Fuse<StoredConversation> | null>(null);
    const [messageFuse, setMessageFuse] = useState<Fuse<StoredMessage> | null>(null);
    const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const { hasData } = useAppStore();

    // Debounce the search query
    useEffect(() => {
        if (searchTimeoutRef.current) {
            clearTimeout(searchTimeoutRef.current);
        }

        if (!query.trim()) {
            setDebouncedQuery('');
            return;
        }

        setIsSearching(true);
        searchTimeoutRef.current = setTimeout(() => {
            setDebouncedQuery(query);
        }, 300); // 300ms debounce

        return () => {
            if (searchTimeoutRef.current) {
                clearTimeout(searchTimeoutRef.current);
            }
        };
    }, [query]);

    // Load data and create Fuse instances - only once when dialog opens and data not already loaded
    useEffect(() => {
        if (!open || !hasData) return;
        // Skip if already initialized with data
        if (conversationFuse && messageFuse && conversations.length > 0) return;

        const loadData = async () => {
            setIsInitializing(true);
            try {
                const convs = await db.conversations.toArray();
                const msgs = await db.messages.limit(50000).toArray(); // Limit for performance

                setConversations(convs);

                // Create Fuse instances for fuzzy search
                setConversationFuse(new Fuse(convs, {
                    keys: ['title'],
                    threshold: 0.3,
                    includeScore: true
                }));

                setMessageFuse(new Fuse(msgs, {
                    keys: ['content'],
                    threshold: 0.4,
                    includeScore: true,
                    ignoreLocation: true
                }));
            } catch (error) {
                console.error('Failed to load search data:', error);
            } finally {
                setIsInitializing(false);
            }
        };

        loadData();
    }, [open, hasData, conversationFuse, messageFuse, conversations.length]);

    // Perform search using debounced query
    useEffect(() => {
        if (!debouncedQuery.trim() || !conversationFuse || !messageFuse) {
            setResults([]);
            setIsSearching(false);
            return;
        }

        // Perform search immediately since debounce already happened
        const searchResults: SearchResult[] = [];

        // Search conversations by title
        const convResults = conversationFuse.search(debouncedQuery, { limit: 10 });
        for (const result of convResults) {
            searchResults.push({
                type: 'conversation',
                conversationId: result.item.id,
                conversationTitle: result.item.title,
                content: result.item.title,
                model: result.item.model,
                timestamp: result.item.createTime
            });
        }

        // Search messages by content
        const msgResults = messageFuse.search(debouncedQuery, { limit: 20 });

        // Group by conversation
        const conversationMap = new Map<string, StoredConversation>();
        for (const conv of conversations) {
            conversationMap.set(conv.id, conv);
        }

        for (const result of msgResults) {
            const conv = conversationMap.get(result.item.conversationId);
            if (!conv) continue;

            // Extract match context
            const content = result.item.content;
            const queryLower = debouncedQuery.toLowerCase();
            const matchIndex = content.toLowerCase().indexOf(queryLower);

            let matchedText = '';
            if (matchIndex !== -1) {
                const start = Math.max(0, matchIndex - 50);
                const end = Math.min(content.length, matchIndex + debouncedQuery.length + 50);
                matchedText = (start > 0 ? '...' : '') +
                    content.slice(start, end) +
                    (end < content.length ? '...' : '');
            } else {
                matchedText = content.slice(0, 100) + (content.length > 100 ? '...' : '');
            }

            searchResults.push({
                type: 'message',
                conversationId: result.item.conversationId,
                conversationTitle: conv.title,
                messageId: result.item.id,
                content: result.item.content,
                role: result.item.role,
                timestamp: result.item.createTime || undefined,
                model: result.item.model || undefined,
                matchedText
            });
        }

        setResults(searchResults);
        setIsSearching(false);
    }, [debouncedQuery, conversationFuse, messageFuse, conversations]);

    const handleSelect = useCallback((result: SearchResult) => {
        onSelectConversation(result.conversationId);
        onOpenChange(false);
        setQuery('');
    }, [onSelectConversation, onOpenChange]);

    // Group results
    const groupedResults = useMemo(() => {
        const convResults = results.filter(r => r.type === 'conversation');
        const msgResults = results.filter(r => r.type === 'message');
        return { conversations: convResults, messages: msgResults };
    }, [results]);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-2xl p-0 gap-0 overflow-hidden" showCloseButton={false}>
                <Command shouldFilter={false} className="rounded-lg border-0">
                    <div className="flex items-center border-b px-1 py-2 gap-2 pt-1">
                        <div className="flex-1 [&>div]:p-0 [&_button]:hidden [&_svg]:hidden">
                            <CommandInput
                                placeholder="Search conversations and messages..."
                                value={query}
                                onValueChange={setQuery}
                                className="border-0"
                            />
                        </div>
                        <button
                            onClick={() => onOpenChange(false)}
                            className="p-1.5 hover:bg-muted rounded shrink-0"
                            type="button"
                        >
                            <X className="h-4 w-4 opacity-50" />
                        </button>
                    </div>

                    <CommandList className="max-h-[400px] overflow-y-auto">
                        {isSearching && query && (
                            <div className="flex items-center justify-center py-6">
                                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                            </div>
                        )}

                        {!isSearching && query && results.length === 0 && (
                            <CommandEmpty>
                                <div className="py-6 text-center">
                                    <FileText className="h-10 w-10 mx-auto mb-2 opacity-50" />
                                    <p>No results found for "{query}"</p>
                                    <p className="text-sm text-muted-foreground mt-1">
                                        Try different keywords
                                    </p>
                                </div>
                            </CommandEmpty>
                        )}

                        {!isSearching && results.length > 0 && (
                            <>
                                {groupedResults.conversations.length > 0 && (
                                    <CommandGroup heading="Conversations">
                                        {groupedResults.conversations.map((result) => (
                                            <CommandItem
                                                key={`conv-${result.conversationId}`}
                                                onSelect={() => handleSelect(result)}
                                                className="flex items-center gap-3 py-3 cursor-pointer"
                                            >
                                                <MessageSquare className="h-4 w-4 text-muted-foreground shrink-0" />
                                                <div className="flex-1 min-w-0">
                                                    <p className="font-medium truncate">{result.conversationTitle}</p>
                                                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                                        {result.timestamp && (
                                                            <span>{format(new Date(result.timestamp), 'MMM d, yyyy')}</span>
                                                        )}
                                                        {result.model && (
                                                            <Badge variant="outline" className="text-[10px]">
                                                                {result.model}
                                                            </Badge>
                                                        )}
                                                    </div>
                                                </div>
                                                <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
                                            </CommandItem>
                                        ))}
                                    </CommandGroup>
                                )}

                                {groupedResults.messages.length > 0 && (
                                    <CommandGroup heading="Messages">
                                        {groupedResults.messages.map((result, index) => (
                                            <CommandItem
                                                key={`msg-${result.messageId}-${index}`}
                                                onSelect={() => handleSelect(result)}
                                                className="flex items-start gap-3 py-3 cursor-pointer"
                                            >
                                                {result.role === 'user' ? (
                                                    <User className="h-4 w-4 mt-0.5 text-blue-500 shrink-0" />
                                                ) : (
                                                    <Bot className="h-4 w-4 mt-0.5 text-green-500 shrink-0" />
                                                )}
                                                <div className="flex-1 min-w-0 overflow-hidden">
                                                    <p className="text-xs text-muted-foreground mb-1 truncate">
                                                        {result.conversationTitle}
                                                    </p>
                                                    <p className="text-sm line-clamp-2">
                                                        <HighlightedText
                                                            text={result.matchedText || ''}
                                                            query={query}
                                                        />
                                                    </p>
                                                    {result.timestamp && (
                                                        <p className="text-xs text-muted-foreground mt-1">
                                                            {format(new Date(result.timestamp), 'MMM d, yyyy h:mm a')}
                                                        </p>
                                                    )}
                                                </div>
                                                <ArrowRight className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
                                            </CommandItem>
                                        ))}
                                    </CommandGroup>
                                )}
                            </>
                        )}

                        {!query && !isInitializing && (
                            <div className="py-6 text-center text-muted-foreground">
                                <Search className="h-10 w-10 mx-auto mb-2 opacity-50" />
                                <p>Start typing to search</p>
                                <p className="text-sm mt-1">
                                    Search across all your conversations and messages
                                </p>
                            </div>
                        )}

                        {!query && isInitializing && (
                            <div className="py-6 text-center text-muted-foreground">
                                <Loader2 className="h-10 w-10 mx-auto mb-2 opacity-50 animate-spin" />
                                <p>Loading search index...</p>
                            </div>
                        )}
                    </CommandList>

                    <div className="flex items-center justify-between px-3 py-2 border-t text-xs text-muted-foreground">
                        <div className="flex items-center gap-4">
                            <span>
                                <kbd className="px-1.5 py-0.5 bg-muted rounded text-[10px]">↑↓</kbd> to navigate
                            </span>
                            <span>
                                <kbd className="px-1.5 py-0.5 bg-muted rounded text-[10px]">Enter</kbd> to select
                            </span>
                            <span>
                                <kbd className="px-1.5 py-0.5 bg-muted rounded text-[10px]">Esc</kbd> to close
                            </span>
                        </div>
                        {results.length > 0 && (
                            <span>{results.length} results</span>
                        )}
                    </div>
                </Command>
            </DialogContent>
        </Dialog>
    );
}

// Highlight matched text
interface HighlightedTextProps {
    text: string;
    query: string;
}

function HighlightedText({ text, query }: HighlightedTextProps) {
    if (!query.trim()) return <>{text}</>;

    const parts = text.split(new RegExp(`(${escapeRegExp(query)})`, 'gi'));

    return (
        <>
            {parts.map((part, i) => (
                part.toLowerCase() === query.toLowerCase() ? (
                    <mark key={i} className="bg-yellow-200 dark:bg-yellow-800 px-0.5 rounded">
                        {part}
                    </mark>
                ) : (
                    <span key={i}>{part}</span>
                )
            ))}
        </>
    );
}

function escapeRegExp(string: string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
