// Raw Data Viewer Component
// Displays the raw JSON data of the selected conversation

import { useMemo, useState, useCallback } from 'react';
import { Copy, Check, ChevronDown, ChevronRight, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

interface RawDataViewerProps {
    className?: string;
}

export function RawDataViewer({ className }: RawDataViewerProps) {
    const { selectedConversation } = useAppStore();
    const [isCopied, setIsCopied] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set(['root', 'root.mapping']));

    const handleCopy = useCallback(async () => {
        if (!selectedConversation) return;
        await navigator.clipboard.writeText(JSON.stringify(selectedConversation, null, 2));
        setIsCopied(true);
        setTimeout(() => setIsCopied(false), 2000);
    }, [selectedConversation]);

    const toggleExpand = useCallback((path: string) => {
        setExpandedPaths(prev => {
            const next = new Set(prev);
            if (next.has(path)) {
                next.delete(path);
            } else {
                next.add(path);
            }
            return next;
        });
    }, []);

    const expandAll = useCallback(() => {
        if (!selectedConversation) return;

        const paths = new Set<string>();

        function collectPaths(obj: unknown, path: string) {
            paths.add(path);
            if (obj && typeof obj === 'object') {
                if (Array.isArray(obj)) {
                    obj.forEach((item, idx) => collectPaths(item, `${path}[${idx}]`));
                } else {
                    Object.entries(obj as Record<string, unknown>).forEach(([key, value]) => {
                        collectPaths(value, `${path}.${key}`);
                    });
                }
            }
        }

        collectPaths(selectedConversation, 'root');
        setExpandedPaths(paths);
    }, [selectedConversation]);

    const collapseAll = useCallback(() => {
        setExpandedPaths(new Set(['root']));
    }, []);

    if (!selectedConversation) {
        return (
            <div className={cn('flex items-center justify-center h-full text-muted-foreground', className)}>
                <p>Select a conversation to view its data</p>
            </div>
        );
    }

    return (
        <div className={cn('flex flex-col h-full', className)}>
            {/* Header */}
            <div className="flex items-center justify-between p-3 border-b gap-2">
                <div className="flex items-center gap-2 flex-1">
                    <div className="relative flex-1 max-w-sm">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                            placeholder="Search in JSON..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="pl-8"
                        />
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={expandAll}>
                        Expand All
                    </Button>
                    <Button variant="outline" size="sm" onClick={collapseAll}>
                        Collapse All
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleCopy}>
                        {isCopied ? (
                            <>
                                <Check className="h-4 w-4 mr-1 text-green-500" />
                                Copied!
                            </>
                        ) : (
                            <>
                                <Copy className="h-4 w-4 mr-1" />
                                Copy JSON
                            </>
                        )}
                    </Button>
                </div>
            </div>

            {/* JSON Tree */}
            <ScrollArea className="flex-1">
                <div className="p-4 font-mono text-sm">
                    <JsonNode
                        data={selectedConversation}
                        path="root"
                        keyName="conversation"
                        expandedPaths={expandedPaths}
                        onToggle={toggleExpand}
                        searchQuery={searchQuery.toLowerCase()}
                        depth={0}
                    />
                </div>
            </ScrollArea>
        </div>
    );
}

interface JsonNodeProps {
    data: unknown;
    path: string;
    keyName: string;
    expandedPaths: Set<string>;
    onToggle: (path: string) => void;
    searchQuery: string;
    depth: number;
}

function JsonNode({ data, path, keyName, expandedPaths, onToggle, searchQuery, depth }: JsonNodeProps) {
    const isExpanded = expandedPaths.has(path);
    const indent = depth * 16;

    // Check if this node matches the search query
    const matchesSearch = useMemo(() => {
        if (!searchQuery) return false;

        const keyMatches = keyName.toLowerCase().includes(searchQuery);
        if (keyMatches) return true;

        if (typeof data === 'string' && data.toLowerCase().includes(searchQuery)) return true;
        if (typeof data === 'number' && data.toString().includes(searchQuery)) return true;

        return false;
    }, [keyName, data, searchQuery]);

    // Primitive values
    if (data === null) {
        return (
            <div style={{ marginLeft: indent }} className={cn(matchesSearch && 'bg-yellow-100 dark:bg-yellow-900')}>
                <span className="text-purple-600 dark:text-purple-400">{keyName}</span>
                <span className="text-muted-foreground">: </span>
                <span className="text-orange-600 dark:text-orange-400">null</span>
            </div>
        );
    }

    if (typeof data === 'boolean') {
        return (
            <div style={{ marginLeft: indent }} className={cn(matchesSearch && 'bg-yellow-100 dark:bg-yellow-900')}>
                <span className="text-purple-600 dark:text-purple-400">{keyName}</span>
                <span className="text-muted-foreground">: </span>
                <span className="text-orange-600 dark:text-orange-400">{data.toString()}</span>
            </div>
        );
    }

    if (typeof data === 'number') {
        return (
            <div style={{ marginLeft: indent }} className={cn(matchesSearch && 'bg-yellow-100 dark:bg-yellow-900')}>
                <span className="text-purple-600 dark:text-purple-400">{keyName}</span>
                <span className="text-muted-foreground">: </span>
                <span className="text-blue-600 dark:text-blue-400">{data}</span>
            </div>
        );
    }

    if (typeof data === 'string') {
        const displayValue = data.length > 200 ? data.slice(0, 200) + '...' : data;
        return (
            <div style={{ marginLeft: indent }} className={cn(matchesSearch && 'bg-yellow-100 dark:bg-yellow-900')}>
                <span className="text-purple-600 dark:text-purple-400">{keyName}</span>
                <span className="text-muted-foreground">: </span>
                <span className="text-green-600 dark:text-green-400">"{displayValue}"</span>
            </div>
        );
    }

    // Arrays
    if (Array.isArray(data)) {
        const items = data;
        const count = items.length;

        if (count === 0) {
            return (
                <div style={{ marginLeft: indent }}>
                    <span className="text-purple-600 dark:text-purple-400">{keyName}</span>
                    <span className="text-muted-foreground">: </span>
                    <span className="text-muted-foreground">[]</span>
                </div>
            );
        }

        return (
            <div>
                <div
                    style={{ marginLeft: indent }}
                    className="cursor-pointer hover:bg-muted/50 rounded"
                    onClick={() => onToggle(path)}
                >
                    {isExpanded ? (
                        <ChevronDown className="h-4 w-4 inline mr-1" />
                    ) : (
                        <ChevronRight className="h-4 w-4 inline mr-1" />
                    )}
                    <span className="text-purple-600 dark:text-purple-400">{keyName}</span>
                    <span className="text-muted-foreground">: </span>
                    <span className="text-muted-foreground">[{count} items]</span>
                </div>
                {isExpanded && (
                    <div>
                        {items.map((item, idx) => (
                            <JsonNode
                                key={idx}
                                data={item}
                                path={`${path}[${idx}]`}
                                keyName={`[${idx}]`}
                                expandedPaths={expandedPaths}
                                onToggle={onToggle}
                                searchQuery={searchQuery}
                                depth={depth + 1}
                            />
                        ))}
                    </div>
                )}
            </div>
        );
    }

    // Objects
    if (typeof data === 'object') {
        const entries = Object.entries(data as Record<string, unknown>);
        const count = entries.length;

        if (count === 0) {
            return (
                <div style={{ marginLeft: indent }}>
                    <span className="text-purple-600 dark:text-purple-400">{keyName}</span>
                    <span className="text-muted-foreground">: </span>
                    <span className="text-muted-foreground">{'{}'}</span>
                </div>
            );
        }

        return (
            <div>
                <div
                    style={{ marginLeft: indent }}
                    className="cursor-pointer hover:bg-muted/50 rounded"
                    onClick={() => onToggle(path)}
                >
                    {isExpanded ? (
                        <ChevronDown className="h-4 w-4 inline mr-1" />
                    ) : (
                        <ChevronRight className="h-4 w-4 inline mr-1" />
                    )}
                    <span className="text-purple-600 dark:text-purple-400">{keyName}</span>
                    <span className="text-muted-foreground">: </span>
                    <span className="text-muted-foreground">{`{${count} keys}`}</span>
                </div>
                {isExpanded && (
                    <div>
                        {entries.map(([key, value]) => (
                            <JsonNode
                                key={key}
                                data={value}
                                path={`${path}.${key}`}
                                keyName={key}
                                expandedPaths={expandedPaths}
                                onToggle={onToggle}
                                searchQuery={searchQuery}
                                depth={depth + 1}
                            />
                        ))}
                    </div>
                )}
            </div>
        );
    }

    return null;
}
