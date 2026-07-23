// Conversation List Component with Virtualization

import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { List } from 'react-window';
import { format } from 'date-fns';
import {
    Search,
    Filter,
    SortAsc,
    SortDesc,
    MessageSquare,
    Brain,
    Globe,
    Code,
    Star,
    Archive,
    ChevronRight,
    Calendar,
    Hash,
    X
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
    DropdownMenuCheckboxItem,
    DropdownMenuGroup
} from '@/components/ui/dropdown-menu';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAppStore } from '@/lib/store';
import { getConversationList, getUniqueModels, type StoredConversation } from '@/lib/database';
import { cn } from '@/lib/utils';

interface ConversationListProps {
    onSelectConversation: (id: string) => void;
}

export function ConversationList({ onSelectConversation }: ConversationListProps) {
    const {
        conversations,
        setConversations,
        filter,
        setFilter,
        selectedConversationId,
        hasData
    } = useAppStore();

    const [isLoading, setIsLoading] = useState(true);
    const [availableModels, setAvailableModels] = useState<string[]>([]);
    const [listHeight, setListHeight] = useState(0); // Start with 0
    const [searchInput, setSearchInput] = useState(filter.search);
    const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const listContainerRef = useRef<HTMLDivElement>(null);

    // Debounce search - update actual filter after user stops typing
    useEffect(() => {
        if (searchTimeoutRef.current) {
            clearTimeout(searchTimeoutRef.current);
        }

        searchTimeoutRef.current = setTimeout(() => {
            if (searchInput !== filter.search) {
                setFilter({ search: searchInput });
            }
        }, 300); // 300ms debounce

        return () => {
            if (searchTimeoutRef.current) {
                clearTimeout(searchTimeoutRef.current);
            }
        };
    }, [searchInput, filter.search, setFilter]);

    // Load conversations
    useEffect(() => {
        if (!hasData) {
            setIsLoading(false);
            return;
        }

        const loadConversations = async () => {
            setIsLoading(true);
            try {
                const models = await getUniqueModels();
                setAvailableModels(models);

                const convs = await getConversationList({
                    search: filter.search || undefined,
                    models: filter.model.length > 0 ? filter.model : undefined,
                    startDate: filter.dateRange[0]?.getTime(),
                    endDate: filter.dateRange[1]?.getTime(),
                    hasThinking: filter.hasThinking ?? undefined,
                    hasWebSearch: filter.hasWebSearch ?? undefined,
                    isArchived: filter.isArchived ?? undefined,
                    isStarred: filter.isStarred ?? undefined,
                    sortBy: filter.sortBy === 'date' ? 'createTime' :
                        filter.sortBy === 'messages' ? 'messageCount' :
                            filter.sortBy === 'words' ? 'wordCount' : 'title',
                    sortOrder: filter.sortOrder
                });

                setConversations(convs);
            } catch (error) {
                console.error('Failed to load conversations:', error);
            } finally {
                setIsLoading(false);
            }
        };

        loadConversations();
    }, [hasData, filter, setConversations]);

    // Update list height on resize
    useEffect(() => {
        const updateHeight = () => {
            if (listContainerRef.current) {
                const height = listContainerRef.current.clientHeight;
                if (height > 0) {
                    setListHeight(height);
                }
            }
        };

        // Initial calculation with a delay to ensure layout is complete
        updateHeight();
        const timer = setTimeout(updateHeight, 50);

        // Use ResizeObserver for dynamic size tracking
        if (listContainerRef.current) {
            const resizeObserver = new ResizeObserver(updateHeight);
            resizeObserver.observe(listContainerRef.current);
            return () => {
                clearTimeout(timer);
                resizeObserver.disconnect();
            };
        }

        return () => clearTimeout(timer);
    }, [isLoading]); // Re-run when loading state changes

    // Filter counts
    const activeFilterCount = useMemo(() => {
        let count = 0;
        if (filter.model.length > 0) count++;
        if (filter.dateRange[0] || filter.dateRange[1]) count++;
        if (filter.hasThinking !== null) count++;
        if (filter.hasWebSearch !== null) count++;
        if (filter.hasCodeExecution !== null) count++;
        if (filter.isArchived !== null) count++;
        if (filter.isStarred !== null) count++;
        return count;
    }, [filter]);

    const clearFilters = useCallback(() => {
        setFilter({
            model: [],
            dateRange: [null, null],
            hasThinking: null,
            hasWebSearch: null,
            hasCodeExecution: null,
            isArchived: null,
            isStarred: null
        });
    }, [setFilter]);

    if (!hasData) {
        return (
            <div className="flex items-center justify-center h-full text-muted-foreground">
                <p>Import your ChatGPT data to get started</p>
            </div>
        );
    }

    return (
        <div id="conversation-list-container" className="flex flex-col h-full">
            {/* Search and Filters Header */}
            <div className="p-3 border-b space-y-2">
                {/* Search bar - full width on its own line */}
                <div className="relative w-full">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Search conversations..."
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                // Immediately apply search on Enter
                                if (searchTimeoutRef.current) {
                                    clearTimeout(searchTimeoutRef.current);
                                }
                                setFilter({ search: searchInput });
                            }
                        }}
                        className="pl-8 h-9 w-full"
                    />
                </div>

                {/* Filters row - all filters on same line, no wrapping */}
                <div className="flex items-center gap-2 overflow-x-auto">
                    {/* Model Filter */}
                    <Select
                        value={filter.model[0] || 'all'}
                        onValueChange={(value) => {
                            if (value) setFilter({ model: value === 'all' ? [] : [value] });
                        }}
                    >
                        <SelectTrigger className="h-8 text-xs min-w-[100px] shrink-0">
                            <SelectValue placeholder="All models" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All models</SelectItem>
                            {availableModels.map((model) => (
                                <SelectItem key={model} value={model}>
                                    {formatModelName(model)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>

                    {/* Filter Dropdown */}
                    <DropdownMenu>
                        <DropdownMenuTrigger>
                            <Button variant="outline" size="sm" className="relative h-8">
                                <Filter className="h-4 w-4" />
                                {activeFilterCount > 0 && (
                                    <span className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-primary text-[10px] text-primary-foreground flex items-center justify-center">
                                        {activeFilterCount}
                                    </span>
                                )}
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                            <DropdownMenuGroup>
                                <DropdownMenuLabel>Filter by Features</DropdownMenuLabel>
                                <DropdownMenuCheckboxItem
                                    checked={filter.hasThinking === true}
                                    onCheckedChange={(checked) =>
                                        setFilter({ hasThinking: checked ? true : null })
                                    }
                                >
                                    <Brain className="h-4 w-4 mr-2 text-purple-500" />
                                    Uses Thinking
                                </DropdownMenuCheckboxItem>
                                <DropdownMenuCheckboxItem
                                    checked={filter.hasWebSearch === true}
                                    onCheckedChange={(checked) =>
                                        setFilter({ hasWebSearch: checked ? true : null })
                                    }
                                >
                                    <Globe className="h-4 w-4 mr-2 text-blue-500" />
                                    Uses Web Search
                                </DropdownMenuCheckboxItem>
                                <DropdownMenuCheckboxItem
                                    checked={filter.hasCodeExecution === true}
                                    onCheckedChange={(checked) =>
                                        setFilter({ hasCodeExecution: checked ? true : null })
                                    }
                                >
                                    <Code className="h-4 w-4 mr-2 text-green-500" />
                                    Uses Code
                                </DropdownMenuCheckboxItem>
                            </DropdownMenuGroup>
                            <DropdownMenuSeparator />
                            <DropdownMenuGroup>
                                <DropdownMenuLabel>Status</DropdownMenuLabel>
                                <DropdownMenuCheckboxItem
                                    checked={filter.isStarred === true}
                                    onCheckedChange={(checked) =>
                                        setFilter({ isStarred: checked ? true : null })
                                    }
                                >
                                    <Star className="h-4 w-4 mr-2 text-yellow-500" />
                                    Starred
                                </DropdownMenuCheckboxItem>
                                <DropdownMenuCheckboxItem
                                    checked={filter.isArchived === true}
                                    onCheckedChange={(checked) =>
                                        setFilter({ isArchived: checked ? true : null })
                                    }
                                >
                                    <Archive className="h-4 w-4 mr-2" />
                                    Archived
                                </DropdownMenuCheckboxItem>
                            </DropdownMenuGroup>
                            {activeFilterCount > 0 && (
                                <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem onClick={clearFilters}>
                                        <X className="h-4 w-4 mr-2" />
                                        Clear All Filters
                                    </DropdownMenuItem>
                                </>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>

                    {/* Sort */}
                    <Select
                        value={filter.sortBy}
                        onValueChange={(value) => {
                            if (value) setFilter({ sortBy: value as 'date' | 'title' | 'messages' | 'words' });
                        }}
                    >
                        <SelectTrigger className="w-24 h-8 text-xs shrink-0">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="date">Date</SelectItem>
                            <SelectItem value="title">Title</SelectItem>
                            <SelectItem value="messages">Messages</SelectItem>
                            <SelectItem value="words">Words</SelectItem>
                        </SelectContent>
                    </Select>

                    <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 w-8 p-0"
                        onClick={() => setFilter({
                            sortOrder: filter.sortOrder === 'desc' ? 'asc' : 'desc'
                        })}
                    >
                        {filter.sortOrder === 'desc' ? (
                            <SortDesc className="h-4 w-4" />
                        ) : (
                            <SortAsc className="h-4 w-4" />
                        )}
                    </Button>
                </div>

                {/* Results count */}
                <div className="text-xs text-muted-foreground">
                    {conversations.length.toLocaleString()} conversation{conversations.length !== 1 ? 's' : ''}
                </div>
            </div>

            {/* Virtualized List */}
            <div ref={listContainerRef} className="flex-1 min-h-0 overflow-hidden">
                {isLoading ? (
                    <div className="space-y-0">
                        {[...Array(8)].map((_, i) => (
                            <div key={i} className="px-3 py-2 border-b border-border/50" style={{ height: 100 }}>
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex-1 min-w-0 space-y-2">
                                        <Skeleton className="h-4 w-3/4" />
                                        <div className="flex items-center gap-3">
                                            <Skeleton className="h-3 w-20" />
                                            <Skeleton className="h-3 w-12" />
                                            <Skeleton className="h-3 w-14" />
                                        </div>
                                    </div>
                                    <div className="flex flex-col items-end gap-1">
                                        <div className="flex gap-1">
                                            <Skeleton className="h-3 w-3 rounded" />
                                            <Skeleton className="h-3 w-3 rounded" />
                                        </div>
                                    </div>
                                    <Skeleton className="h-4 w-4 shrink-0 mt-1" />
                                </div>
                                <div className="mt-2">
                                    <Skeleton className="h-5 w-20 rounded-full" />
                                </div>
                            </div>
                        ))}
                    </div>
                ) : conversations.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-full text-muted-foreground p-4">
                        <MessageSquare className="h-12 w-12 mb-4 opacity-50" />
                        <p className="text-center">No conversations found</p>
                        {filter.search && (
                            <p className="text-sm mt-2">Try adjusting your search or filters</p>
                        )}
                    </div>
                ) : listHeight === 0 ? (
                    // Waiting for container to be measured
                    <div className="flex items-center justify-center h-full text-muted-foreground">
                        Loading...
                    </div>
                ) : (
                    <List<ConversationRowProps>
                        style={{ height: listHeight }}
                        rowCount={conversations.length}
                        rowHeight={100}
                        overscanCount={5}
                        rowComponent={ConversationRow}
                        rowProps={{
                            conversations,
                            selectedConversationId,
                            onSelectConversation
                        }}
                    />
                )}
            </div>
        </div>
    );
}

// Row props interface for react-window v2
interface ConversationRowProps {
    conversations: StoredConversation[];
    selectedConversationId: string | null;
    onSelectConversation: (id: string) => void;
}

// Row component for virtualized list - receives index/style/ariaAttributes from react-window plus our custom props
function ConversationRow(props: {
    ariaAttributes: { 'aria-posinset': number; 'aria-setsize': number; role: 'listitem' };
    index: number;
    style: React.CSSProperties;
} & ConversationRowProps) {
    const { index, style, conversations, selectedConversationId, onSelectConversation } = props;
    const conv = conversations[index];
    if (!conv) return null;

    const isSelected = conv.id === selectedConversationId;

    return (
        <div
            style={style}
            className={cn(
                'px-3 py-2 cursor-pointer border-b border-border/50 hover:bg-muted/50 transition-colors',
                isSelected && 'bg-primary/10 border-l-2 border-l-primary'
            )}
            onClick={() => onSelectConversation(conv.id)}
        >
            <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                    <h3 className="font-medium text-sm truncate">
                        {conv.title || 'Untitled'}
                    </h3>
                    <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            {format(new Date(conv.createTime), 'MMM d, yyyy')}
                        </span>
                        <span className="flex items-center gap-1">
                            <MessageSquare className="h-3 w-3" />
                            {conv.messageCount}
                        </span>
                        <span className="flex items-center gap-1">
                            <Hash className="h-3 w-3" />
                            {conv.wordCount.toLocaleString()}
                        </span>
                    </div>
                </div>

                <div className="flex flex-col items-end gap-1">
                    <div className="flex items-center gap-1">
                        {conv.isStarred && (
                            <Star className="h-3 w-3 text-yellow-500 fill-yellow-500" />
                        )}
                        {conv.isArchived && (
                            <Archive className="h-3 w-3 text-muted-foreground" />
                        )}
                    </div>
                    <div className="flex items-center gap-1">
                        {conv.hasThinking && (
                            <Tooltip>
                                <TooltipTrigger>
                                    <Brain className="h-3 w-3 text-purple-500" />
                                </TooltipTrigger>
                                <TooltipContent>Uses thinking</TooltipContent>
                            </Tooltip>
                        )}
                        {conv.hasWebSearch && (
                            <Tooltip>
                                <TooltipTrigger>
                                    <Globe className="h-3 w-3 text-blue-500" />
                                </TooltipTrigger>
                                <TooltipContent>Uses web search</TooltipContent>
                            </Tooltip>
                        )}
                        {conv.hasCodeExecution && (
                            <Tooltip>
                                <TooltipTrigger>
                                    <Code className="h-3 w-3 text-green-500" />
                                </TooltipTrigger>
                                <TooltipContent>Uses code execution</TooltipContent>
                            </Tooltip>
                        )}
                    </div>
                </div>

                <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0 mt-1" />
            </div>

            <div className="mt-1">
                <Badge variant="outline" className="text-xs">
                    {formatModelName(conv.model)}
                </Badge>
            </div>
        </div>
    );
}

// Format model name for display
function formatModelName(model: string): string {
    if (!model) return 'Unknown';

    // Common model name mappings
    const modelMap: Record<string, string> = {
        'gpt-4': 'GPT-4',
        'gpt-4-turbo': 'GPT-4 Turbo',
        'gpt-4o': 'GPT-4o',
        'gpt-4o-mini': 'GPT-4o Mini',
        'gpt-3.5-turbo': 'GPT-3.5 Turbo',
        'gpt-5': 'GPT-5',
        'o1-preview': 'o1 Preview',
        'o1-mini': 'o1 Mini',
        'o1': 'o1'
    };

    // Check for exact match
    if (modelMap[model]) return modelMap[model];

    // Check for partial matches
    for (const [key, value] of Object.entries(modelMap)) {
        if (model.includes(key)) return value;
    }

    // Return cleaned up original
    return model.replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
}
