// Conversation Tree Visualization Component
// Git-style branch visualization using React Flow

import { useMemo, useCallback, useEffect, useState } from 'react';
import {
    ReactFlow,
    type Node,
    type Edge,
    Background,
    Controls,
    MiniMap,
    useNodesState,
    useEdgesState,
    Handle,
    Position,
    type NodeProps
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { format } from 'date-fns';
import { User, Bot, Settings, Wrench, GitBranch, MessageSquare, Mic, PlayCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useAppStore } from '@/lib/store';
import { flattenTreeForVisualization, type ConversationTree } from '@/lib/treeBuilder';
import type { Message } from '@/types/chatgpt';
import { cn } from '@/lib/utils';

interface ConversationTreeViewProps {
    className?: string;
}

export function ConversationTreeView({ className }: ConversationTreeViewProps) {
    const {
        selectedConversation,
        conversationTree,
        currentPath,
        setCurrentPath,
        collapseAgenticMessages
    } = useAppStore();

    // Track dark mode
    const [isDarkMode, setIsDarkMode] = useState(false);

    useEffect(() => {
        // Check initial theme
        const checkTheme = () => {
            setIsDarkMode(document.documentElement.classList.contains('dark'));
        };
        checkTheme();

        // Watch for theme changes
        const observer = new MutationObserver(checkTheme);
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

        return () => observer.disconnect();
    }, []);

    // Build nodes and edges from tree
    const { nodes: initialNodes, edges: initialEdges } = useMemo(() => {
        if (!conversationTree) {
            return { nodes: [], edges: [] };
        }

        const { nodes: flatNodes, edges: flatEdges } = flattenTreeForVisualization(conversationTree, collapseAgenticMessages, currentPath);

        // Convert to React Flow format
        const nodes: Node[] = flatNodes
            .filter(n => n.message !== null) // Skip root node without message
            .map(n => ({
                id: n.id,
                type: 'messageNode',
                position: { x: n.x, y: n.y },
                data: {
                    message: n.message,
                    isCurrentPath: n.isCurrentPath,
                    isBranchPoint: n.isBranchPoint,
                    depth: n.depth,
                    branchIndex: n.branchIndex,
                    tree: conversationTree,
                    currentPath
                }
            }));

        const edges: Edge[] = flatEdges
            .filter(e => {
                // Filter out edges from root node without message
                const sourceNode = flatNodes.find(n => n.id === e.source);
                const targetNode = flatNodes.find(n => n.id === e.target);
                return sourceNode?.message !== null && targetNode?.message !== null;
            })
            .map(e => ({
                id: e.id,
                source: e.source,
                target: e.target,
                type: 'smoothstep',
                style: {
                    stroke: e.isCurrentPath ? '#6366f1' : '#9ca3af',
                    strokeWidth: e.isCurrentPath ? 3 : 1.5,
                    opacity: e.isCurrentPath ? 1 : 0.6
                }
            }));

        return { nodes, edges };
    }, [conversationTree, currentPath, collapseAgenticMessages]);

    // State for nodes and edges
    const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
    const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

    // Update nodes/edges when initial values change
    useEffect(() => {
        setNodes(initialNodes);
        setEdges(initialEdges);
    }, [initialNodes, initialEdges, setNodes, setEdges]);

    // Handle node click - navigate to that branch
    const onNodeClick = useCallback((_event: React.MouseEvent, node: Node) => {
        if (!conversationTree) return;

        // Build path from root to this node
        const newPath: string[] = [];
        let currentId: string | null = node.id;

        while (currentId) {
            newPath.unshift(currentId);
            const treeNode = conversationTree.nodeMap.get(currentId);
            currentId = treeNode?.parentId || null;
        }

        // Continue path to the end (follow first child)
        let lastNode = conversationTree.nodeMap.get(node.id);
        while (lastNode && lastNode.children.length > 0) {
            const nextNode = lastNode.children[0];
            newPath.push(nextNode.id);
            lastNode = nextNode;
        }

        setCurrentPath(newPath);
    }, [conversationTree, setCurrentPath]);

    if (!selectedConversation || !conversationTree) {
        return (
            <div className={cn('flex items-center justify-center h-full text-muted-foreground', className)}>
                <div className="text-center">
                    <GitBranch className="h-12 w-12 mx-auto mb-4 opacity-50" />
                    <p>Select a conversation to view its tree</p>
                </div>
            </div>
        );
    }

    if (nodes.length === 0) {
        return (
            <div className={cn('flex items-center justify-center h-full text-muted-foreground', className)}>
                <p>No messages in this conversation</p>
            </div>
        );
    }

    return (
        <div className={cn('h-full w-full relative', className)}>
            <TooltipProvider>
                <ReactFlow
                    nodes={nodes}
                    edges={edges}
                    onNodesChange={onNodesChange}
                    onEdgesChange={onEdgesChange}
                    onNodeClick={onNodeClick}
                    nodeTypes={nodeTypes}
                    colorMode={isDarkMode ? 'dark' : 'light'}
                    nodesDraggable={false}
                    nodesConnectable={false}
                    elementsSelectable={false}
                    fitView
                    fitViewOptions={{ padding: 0.2 }}
                    minZoom={0.1}
                    maxZoom={2}
                    defaultEdgeOptions={{
                        type: 'smoothstep'
                    }}
                >
                    <Background />
                    <Controls />
                    <MiniMap
                        nodeColor={(node) => {
                            const data = node.data as unknown as MessageNodeData;
                            if (data?.isCurrentPath) return '#6366f1';
                            if (data?.message?.author.role === 'user') return '#3b82f6';
                            if (data?.message?.author.role === 'assistant') return '#10b981';
                            return '#9ca3af';
                        }}
                        maskColor={isDarkMode ? "rgba(255, 255, 255, 0.1)" : "rgba(0, 0, 0, 0.1)"}
                    />

                    {/* Legend - inside ReactFlow */}
                    <div className="absolute top-4 right-4 bg-background/90 backdrop-blur border rounded-lg p-3 text-xs space-y-2 z-10">
                        <p className="font-medium">Legend</p>
                        <div className="flex items-center gap-2">
                            <div className="w-3 h-3 rounded-full bg-primary" />
                            <span>Current path</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <User className="h-3 w-3" />
                            <span>User message</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <Bot className="h-3 w-3" />
                            <span>Assistant message</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <GitBranch className="h-3 w-3" />
                            <span>Branch point</span>
                        </div>
                    </div>

                    {/* Tree Stats - inside ReactFlow */}
                    <div className="absolute top-4 left-4 bg-background/90 backdrop-blur border rounded-lg p-3 text-xs z-10">
                        <div className="flex items-center gap-4">
                            <div className="flex items-center gap-1">
                                <MessageSquare className="h-3 w-3" />
                                <span>{nodes.length} messages</span>
                            </div>
                            <div className="flex items-center gap-1">
                                <GitBranch className="h-3 w-3" />
                                <span>{conversationTree.branchPoints.length} branches</span>
                            </div>
                            <div>
                                Depth: {conversationTree.maxDepth}
                            </div>
                        </div>
                    </div>
                </ReactFlow>
            </TooltipProvider>
        </div>
    );
}

// Custom Node Types
interface MessageNodeData {
    message: Message | null;
    isCurrentPath: boolean;
    isBranchPoint: boolean;
    depth: number;
    branchIndex: number;
    tree: ConversationTree;
    currentPath: string[];
}

function MessageNode({ data, selected }: NodeProps) {
    const { message, isCurrentPath, isBranchPoint } = data as unknown as MessageNodeData;

    if (!message) return null;

    const role = message.author.role;
    const isUser = role === 'user';
    const isAssistant = role === 'assistant';
    const isSystem = role === 'system';
    const isTool = role === 'tool';
    const isSyntheticRoot = message.metadata?.is_synthetic_root === true;

    const previewText = (() => {
        const content = message.content;
        let text = '';

        if (content.content_type === 'text' || content.content_type === 'multimodal_text') {
            const parts = (content as { parts: unknown[] }).parts || [];
            text = parts.map(p => {
                if (typeof p === 'string') return p;
                if (p && typeof p === 'object' && 'content_type' in p && (p as { content_type: string }).content_type === 'audio_transcription' && 'text' in p) {
                    return (p as { text: string }).text;
                }
                return '';
            }).filter(t => t.length > 0).join(' ');
        } else if (content.content_type === 'code') {
            text = '[Code]';
        } else if (content.content_type === 'thoughts') {
            text = '[Thinking...]';
        } else if (content.content_type === 'execution_output') {
            text = '[Output]';
        }

        return text.slice(0, 50) + (text.length > 50 ? '...' : '');
    })();

    const isVoice = (() => {
        if (message.metadata?.voice_mode_message) return true;
        if (message.content.content_type === 'multimodal_text') {
            const parts = (message.content as { parts?: unknown[] }).parts || [];
            return parts.some(p =>
                p && typeof p === 'object' &&
                'content_type' in p &&
                ((p as { content_type: string }).content_type === 'audio_transcription' ||
                    (p as { content_type: string }).content_type === 'audio_asset_pointer')
            );
        }
        return false;
    })();

    return (
        <Tooltip>
            <TooltipTrigger>
                <div
                    className={cn(
                        'px-3 py-2 rounded-lg border-2 w-44 cursor-pointer transition-all',
                        isCurrentPath ? 'border-primary shadow-lg' : 'border-border',
                        isUser && 'bg-zinc-800 text-white dark:bg-white dark:text-black',
                        isAssistant && 'bg-muted',
                        (isSystem && !isSyntheticRoot) && 'bg-yellow-50 dark:bg-yellow-950',
                        isSyntheticRoot && 'bg-gradient-to-r from-primary/20 to-primary/10 border-primary/50',
                        isTool && 'bg-blue-50 dark:bg-blue-950',
                        selected && 'ring-2 ring-primary ring-offset-2',
                        isBranchPoint && !isSyntheticRoot && 'ring-1 ring-orange-500'
                    )}
                >
                    <Handle type="target" position={Position.Top} className="bg-primary!" />

                    <div className="flex items-center gap-2 mb-1">
                        <MessageRoleIcon
                            role={role}
                            isSyntheticRoot={isSyntheticRoot}
                            className={cn("h-3 w-3 shrink-0", isSyntheticRoot && "text-primary")}
                        />
                        <span className="text-xs font-medium capitalize truncate">
                            {isSyntheticRoot ? 'Start' : role}
                        </span>
                        {isVoice && (
                            <Mic className="h-3 w-3 text-violet-500" />
                        )}
                        {isBranchPoint && !isSyntheticRoot && (
                            <GitBranch className="h-3 w-3 text-orange-500" />
                        )}
                    </div>

                    <p className={cn(
                        "text-xs truncate",
                        isUser ? "text-zinc-300 dark:text-zinc-600" : "text-muted-foreground"
                    )}>
                        {previewText || '(empty)'}
                    </p>

                    {message.create_time && (
                        <p className={cn(
                            "text-[10px] mt-1",
                            isUser ? "text-zinc-400 dark:text-zinc-500" : "text-muted-foreground"
                        )}>
                            {format(new Date(message.create_time * 1000), 'h:mm a')}
                        </p>
                    )}

                    <Handle type="source" position={Position.Bottom} className="bg-primary!" />
                </div>
            </TooltipTrigger>
            <TooltipContent side="right" className="max-w-75">
                <div className="space-y-2">
                    <div className="flex items-center gap-2">
                        <MessageRoleIcon
                            role={role}
                            isSyntheticRoot={isSyntheticRoot}
                            className="h-4 w-4"
                        />
                        <span className="font-medium capitalize">{role}</span>
                        {message.metadata?.model_slug && (
                            <Badge variant="outline" className="text-[10px]">
                                {message.metadata.model_slug}
                            </Badge>
                        )}
                    </div>
                    <p className="text-sm">{previewText || '(empty message)'}</p>
                    {message.create_time && (
                        <p className="text-xs text-muted-foreground">
                            {format(new Date(message.create_time * 1000), 'MMM d, yyyy h:mm a')}
                        </p>
                    )}
                </div>
            </TooltipContent>
        </Tooltip>
    );
}

function MessageRoleIcon({
    role,
    isSyntheticRoot,
    className
}: {
    role: string;
    isSyntheticRoot: boolean;
    className?: string;
}) {
    if (isSyntheticRoot) return <PlayCircle className={className} />;
    switch (role) {
        case 'user': return <User className={className} />;
        case 'assistant': return <Bot className={className} />;
        case 'system': return <Settings className={className} />;
        case 'tool': return <Wrench className={className} />;
        default: return <MessageSquare className={className} />;
    }
}

const nodeTypes = {
    messageNode: MessageNode
};
