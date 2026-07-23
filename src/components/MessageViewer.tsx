// Message Viewer Component with Branch Navigation

import React, { useMemo, useState, useCallback, Fragment, useEffect, useRef } from 'react';
import { format } from 'date-fns';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import 'katex/dist/katex.min.css';
import 'highlight.js/styles/github-dark.css';
import {
    User,
    Bot,
    Settings,
    Wrench,
    ChevronDown,
    ChevronUp,
    ChevronLeft,
    ChevronRight,
    Brain,
    Globe,
    Copy,
    Check,
    Clock,
    GitBranch,
    ExternalLink,
    Cog,
    Sparkles,
    Mic,
    Download,
    FileJson,
    FileText,
    FileCode,
    Monitor,
    Image as ImageIcon,
    UserCircle,
    Paperclip,
    File,
    PanelRight
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import {
    ResizableHandle,
    ResizablePanel,
    ResizablePanelGroup
} from '@/components/ui/resizable';
import {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle
} from '@/components/ui/sheet';

import { useAppStore } from '@/lib/store';
import { useAssetStore } from '@/lib/assetStore';
import { getMessagesAlongPath, getVisibleMessages, buildPathToNode, type ConversationTree } from '@/lib/treeBuilder';
import type { Message, ThoughtsContent, CodeContent, TextContent, ContentReference, ComputerOutputContent, UserEditableContextContent, Attachment, ImageItem, ProductInfo, ImageAssetPointerPart, MultimodalContent, NavListItem, ImageGroupImage } from '@/types/chatgpt';
import { cn } from '@/lib/utils';
import { GitGraphSidebar } from './GitGraphSidebar';
import { exportToMarkdown, exportToHTML, exportToJSON, downloadFile, sanitizeFilename } from '@/lib/exportUtils';

// Helper to determine if a message is an "agentic" (intermediate) message
function isAgenticMessage(message: Message): boolean {
    const contentType = message.content.content_type;

    // Messages sent to a specific tool recipient (not "all") are agentic
    if (message.recipient && message.recipient !== 'all') {
        return true;
    }

    // Empty assistant messages (first empty response before actual content)
    if (message.author.role === 'assistant' && (contentType === 'text' || contentType === 'multimodal_text')) {
        const parts = (message.content as { parts?: unknown[] }).parts || [];
        const textContent = parts.map(p => {
            if (typeof p === 'string') return p;
            if (p && typeof p === 'object' && 'content_type' in p && (p as { content_type: string }).content_type === 'audio_transcription' && 'text' in p) {
                return (p as { text: string }).text;
            }
            return '';
        }).join('').trim();
        if (!textContent) {
            return true;
        }
    }

    // Thinking and reasoning messages
    if (contentType === 'thoughts' || contentType === 'reasoning_recap') {
        return true;
    }

    // Code execution messages
    if (contentType === 'code' || contentType === 'execution_output') {
        return true;
    }

    // Web browsing messages
    if (contentType === 'tether_browsing_display' || contentType === 'tether_quote') {
        return true;
    }

    // Tool messages (except image generation tool messages)
    if (message.author.role === 'tool') {
        // Check if this is an image generation tool message - these should NOT be hidden
        if (message.content.content_type === 'multimodal_text' && message.metadata?.image_gen_title) {
            return false;
        }
        // Check if content contains generated images
        if (message.content.content_type === 'multimodal_text') {
            const parts = (message.content as { parts?: unknown[] }).parts || [];
            const hasGeneratedImage = parts.some(p =>
                p && typeof p === 'object' &&
                'content_type' in p &&
                (p as { content_type: string }).content_type === 'image_asset_pointer' &&
                'metadata' in p &&
                ((p as { metadata?: { dalle?: unknown } }).metadata?.dalle ||
                    (p as { metadata?: { generation?: unknown } }).metadata?.generation)
            );
            if (hasGeneratedImage) {
                return false;
            }
        }
        return true;
    }

    // Messages with reasoning status that are not the final answer
    if (message.metadata?.reasoning_status && message.metadata.reasoning_status !== 'reasoning_ended') {
        return true;
    }

    // System error messages
    if (contentType === 'system_error') {
        return true;
    }

    // Hidden messages
    if (message.metadata?.is_visually_hidden_from_conversation) {
        return true;
    }

    return false;
}

// Helper to detect voice mode messages
function isVoiceMessage(message: Message): boolean {
    // Check if this is a voice mode message based on metadata
    if (message.metadata?.voice_mode_message) {
        return true;
    }

    // Check if content has audio transcription parts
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
}

// Group consecutive agentic messages
interface MessageGroup {
    type: 'single' | 'agentic-group';
    messages: Message[];
}

function groupMessages(messages: Message[], collapseAgentic: boolean): MessageGroup[] {
    if (!collapseAgentic) {
        return messages.map(msg => ({ type: 'single', messages: [msg] }));
    }

    const groups: MessageGroup[] = [];
    let currentAgenticGroup: Message[] = [];

    for (const message of messages) {
        if (isAgenticMessage(message)) {
            currentAgenticGroup.push(message);
        } else {
            // Flush any pending agentic group
            if (currentAgenticGroup.length > 0) {
                groups.push({ type: 'agentic-group', messages: currentAgenticGroup });
                currentAgenticGroup = [];
            }
            groups.push({ type: 'single', messages: [message] });
        }
    }

    // Flush remaining agentic messages
    if (currentAgenticGroup.length > 0) {
        groups.push({ type: 'agentic-group', messages: currentAgenticGroup });
    }

    return groups;
}

interface MessageViewerProps {
    className?: string;
}

export function MessageViewer({ className }: MessageViewerProps) {
    const {
        selectedConversation,
        conversationTree,
        currentPath,
        setCurrentPath,
        showSystemMessages,
        expandAllThinking,
        setExpandAllThinking,
        collapseAgenticMessages,
        gitGraphOpen,
        setGitGraphOpen
    } = useAppStore();

    // Track if we're on mobile using media query
    const [isMobile, setIsMobile] = useState(false);

    useEffect(() => {
        const mediaQuery = window.matchMedia('(max-width: 767px)');
        const handleChange = (e: MediaQueryListEvent | MediaQueryList) => setIsMobile(e.matches);
        handleChange(mediaQuery);
        mediaQuery.addEventListener('change', handleChange);
        return () => mediaQuery.removeEventListener('change', handleChange);
    }, []);

    // Handle node selection from git graph (changes the path/branch)
    const handleNodeSelect = useCallback((nodeId: string) => {
        if (!conversationTree || !selectedConversation) return;

        // Build path from root to selected node
        const pathToNode = buildPathToNode(selectedConversation.mapping, nodeId);

        // Then continue from the selected node to a leaf (following first child)
        const node = conversationTree.nodeMap.get(nodeId);
        if (node) {
            let current = node.children[0];
            while (current) {
                pathToNode.push(current.id);
                current = current.children[0];
            }
        }

        setCurrentPath(pathToNode);
    }, [conversationTree, selectedConversation, setCurrentPath]);

    const rootRef = useRef<HTMLDivElement>(null);
    const scrollAttemptRef = useRef(0);
    const pendingScrollRef = useRef<string | null>(null);

    const queryAllInScope = useCallback((selector: string) => {
        if (rootRef.current) {
            return rootRef.current.querySelectorAll<HTMLElement>(selector);
        }
        return document.querySelectorAll<HTMLElement>(selector);
    }, []);

    const pickVisibleElement = useCallback((elements: NodeListOf<HTMLElement>) => {
        for (const element of elements) {
            if (element.getClientRects().length > 0) return element;
        }
        return elements[0] ?? null;
    }, []);

    const findMessageElement = useCallback((nodeId: string): HTMLElement | null => {
        const directMatches = queryAllInScope(`[id="message-${nodeId}"]`);
        const directVisible = pickVisibleElement(directMatches);
        if (directVisible) return directVisible;

        const triggers = queryAllInScope('[data-message-ids]');
        for (const trigger of triggers) {
            const ids = trigger.getAttribute('data-message-ids')?.split(',') ?? [];
            if (!ids.includes(nodeId)) continue;
            let element = trigger.closest('[id^="message-"]') as HTMLElement | null;
            if (element && element.getClientRects().length > 0) return element;
            if (ids[0]) {
                const fallbackMatches = queryAllInScope(`[id="message-${ids[0]}"]`);
                element = pickVisibleElement(fallbackMatches);
                if (element) return element;
            }
        }

        return null;
    }, [pickVisibleElement, queryAllInScope]);

    const scrollElementIntoView = useCallback((element: HTMLElement) => {
        const viewport = element.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
        if (!viewport) {
            element.scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
        }

        const viewportRect = viewport.getBoundingClientRect();
        const elementRect = element.getBoundingClientRect();
        const offset = elementRect.top - viewportRect.top;
        const targetScrollTop = viewport.scrollTop + offset - (viewport.clientHeight / 2) + (elementRect.height / 2);
        const maxScrollTop = viewport.scrollHeight - viewport.clientHeight;
        const clampedTop = Math.max(0, Math.min(targetScrollTop, maxScrollTop));

        viewport.scrollTo({ top: clampedTop, behavior: 'smooth' });
    }, []);

    const attemptScrollToNode = useCallback((nodeId: string, maxAttempts = 15) => {
        const attemptToken = ++scrollAttemptRef.current;

        const attemptScroll = (remaining: number) => {
            if (scrollAttemptRef.current !== attemptToken) return;
            const element = findMessageElement(nodeId);
            if (element) {
                scrollElementIntoView(element);
                // Add a brief highlight effect
                element.classList.add('ring-2', 'ring-primary', 'ring-offset-2');
                setTimeout(() => {
                    element.classList.remove('ring-2', 'ring-primary', 'ring-offset-2');
                }, 1500);
                pendingScrollRef.current = null;
                return;
            }

            if (remaining > 0) {
                setTimeout(() => attemptScroll(remaining - 1), 100);
            }
        };

        attemptScroll(maxAttempts);
    }, [findMessageElement, scrollElementIntoView]);

    // Handle scroll to message (just scrolls, doesn't change path)
    const handleScrollToMessage = useCallback((nodeId: string) => {
        pendingScrollRef.current = nodeId;
        attemptScrollToNode(nodeId);
    }, [attemptScrollToNode]);

    // Get messages along current path
    const messages = useMemo(() => {
        if (!conversationTree) return [];

        const allMessages = getMessagesAlongPath(conversationTree, currentPath);
        return showSystemMessages
            ? allMessages
            : getVisibleMessages(allMessages);
    }, [conversationTree, currentPath, showSystemMessages]);

    useEffect(() => {
        const pendingId = pendingScrollRef.current;
        if (!pendingId) return;
        attemptScrollToNode(pendingId);
    }, [messages, currentPath, showSystemMessages, attemptScrollToNode]);

    // Group messages based on agentic setting
    const messageGroups = useMemo(() => {
        return groupMessages(messages, collapseAgenticMessages);
    }, [messages, collapseAgenticMessages]);

    // Handle branch navigation
    const handleBranchSelect = useCallback((nodeId: string, branchIndex: number) => {
        if (!conversationTree) return;

        const node = conversationTree.nodeMap.get(nodeId);
        if (!node) return;

        const parentNode = node.parentId ? conversationTree.nodeMap.get(node.parentId) : null;
        if (!parentNode || parentNode.children.length <= 1) return;

        const selectedBranch = parentNode.children[branchIndex];
        if (!selectedBranch) return;

        // Build new path: path to parent + selected branch and its descendants
        const parentIndex = currentPath.indexOf(parentNode.id);
        if (parentIndex === -1) return;

        const newPath = currentPath.slice(0, parentIndex + 1);

        // Add selected branch
        let current = selectedBranch;
        while (current) {
            newPath.push(current.id);
            // Follow first child if exists
            current = current.children[0];
        }

        setCurrentPath(newPath);
    }, [conversationTree, currentPath, setCurrentPath]);

    if (!selectedConversation || !conversationTree) {
        return (
            <div className={cn('flex items-center justify-center h-full text-muted-foreground', className)}>
                <p>Select a conversation to view</p>
            </div>
        );
    }

    // Shared header content
    const headerContent = (
        <>
            <div className="min-w-0 flex-1">
                <h2 className="font-semibold truncate text-sm md:text-base">{selectedConversation.title}</h2>
                <p className="text-xs md:text-sm text-muted-foreground">
                    {format(new Date(selectedConversation.create_time * 1000), 'MMM d, yyyy')}
                </p>
            </div>
            <div className="flex items-center gap-1 md:gap-2 shrink-0">
                <Badge variant="outline" className="hidden md:inline-flex text-xs">{selectedConversation.default_model_slug}</Badge>
                {conversationTree.branchPoints.length > 0 && (
                    <Badge variant="secondary" className="flex items-center gap-1 text-xs">
                        <GitBranch className="h-3 w-3" />
                        <span className="hidden sm:inline">{conversationTree.branchPoints.length} branches</span>
                        <span className="sm:hidden">{conversationTree.branchPoints.length}</span>
                    </Badge>
                )}
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0"
                                onClick={() => setExpandAllThinking(!expandAllThinking)}
                            >
                                <Brain className={cn('h-4 w-4', expandAllThinking && 'text-purple-500')} />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                            {expandAllThinking ? 'Collapse all thinking' : 'Expand all thinking'}
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>

                {/* Export Dropdown */}
                <DropdownMenu>
                    <DropdownMenuTrigger>
                        <Button variant="outline" size="sm" className="gap-1.5 h-8">
                            <Download className="h-4 w-4" />
                            <span className="hidden sm:inline">Export</span>
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => {
                            const md = exportToMarkdown(selectedConversation);
                            downloadFile(md, `${sanitizeFilename(selectedConversation.title)}.md`, 'text/markdown');
                        }}>
                            <FileText className="h-4 w-4 mr-2" />
                            Export as Markdown
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => {
                            const html = exportToHTML(selectedConversation);
                            downloadFile(html, `${sanitizeFilename(selectedConversation.title)}.html`, 'text/html');
                        }}>
                            <FileCode className="h-4 w-4 mr-2" />
                            Export as HTML
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => {
                            const json = exportToJSON(selectedConversation);
                            downloadFile(json, `${sanitizeFilename(selectedConversation.title)}.json`, 'application/json');
                        }}>
                            <FileJson className="h-4 w-4 mr-2" />
                            Export as JSON
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>

                {/* Git Graph Toggle */}
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger>
                            <Button
                                variant={gitGraphOpen ? 'secondary' : 'ghost'}
                                size="sm"
                                className="h-8 w-8 p-0"
                                onClick={() => setGitGraphOpen(!gitGraphOpen)}
                            >
                                <PanelRight className="h-4 w-4" />
                            </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                            {gitGraphOpen ? 'Close Git Graph' : 'Open Git Graph'}
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            </div>
        </>
    );

    // Shared messages content
    const messagesContent = (
        <ScrollArea className="flex-1">
            <div className="p-4 space-y-4">
                {messageGroups.map((group, groupIndex) => (
                    <Fragment key={groupIndex}>
                        {group.type === 'single' ? (
                            <MessageBubble
                                key={group.messages[0].id}
                                message={group.messages[0]}
                                tree={conversationTree}
                                currentPath={currentPath}
                                onBranchSelect={handleBranchSelect}
                                expandThinking={expandAllThinking}
                            />
                        ) : (
                            <AgenticMessageGroup
                                key={`agentic-${groupIndex}`}
                                messages={group.messages}
                                tree={conversationTree}
                                currentPath={currentPath}
                                onBranchSelect={handleBranchSelect}
                                expandThinking={expandAllThinking}
                            />
                        )}
                    </Fragment>
                ))}
            </div>
        </ScrollArea>
    );

    return (
        <div ref={rootRef} className={cn('h-full', className)}>
            {isMobile ? (
                <>
                    {/* Mobile Layout */}
                    <div className="h-full flex flex-col">
                        {/* Mobile Header */}
                        <div className="flex items-center gap-2 p-3 border-b">
                            {headerContent}
                        </div>

                        {/* Messages */}
                        {messagesContent}
                    </div>

                    {/* Mobile Git Graph Sheet */}
                    <Sheet open={gitGraphOpen} onOpenChange={setGitGraphOpen}>
                        <SheetContent side="right" className="w-full sm:w-[400px] p-0" showCloseButton={false}>
                            {/* Hidden but required for accessibility */}
                            <SheetHeader className="sr-only">
                                <SheetTitle>Conversation Tree</SheetTitle>
                            </SheetHeader>
                            <div className="h-full">
                                <GitGraphSidebar
                                    tree={conversationTree}
                                    currentPath={currentPath}
                                    onNodeSelect={(nodeId) => {
                                        handleNodeSelect(nodeId);
                                        setGitGraphOpen(false);
                                    }}
                                    onScrollToMessage={(nodeId) => {
                                        handleScrollToMessage(nodeId);
                                        setGitGraphOpen(false);
                                    }}
                                    isOpen={true}
                                    onToggle={() => setGitGraphOpen(false)}
                                />
                            </div>
                        </SheetContent>
                    </Sheet>
                </>
            ) : (
                <>
                    {/* Desktop Layout */}
                    <div className="h-full">
                        <ResizablePanelGroup orientation="horizontal" className="h-full">
                            {/* Main Chat Area */}
                            <ResizablePanel minSize={400}>
                                <div className="flex flex-col h-full min-w-0">
                                    {/* Header */}
                                    <div className="flex items-center justify-between p-4 border-b">
                                        {headerContent}
                                    </div>

                                    {/* Messages */}
                                    {messagesContent}
                                </div>
                            </ResizablePanel>

                            {/* Git Graph Sidebar */}
                            {gitGraphOpen && (
                                <>
                                    <ResizableHandle withHandle />
                                    <ResizablePanel defaultSize={280} minSize={200} maxSize={400} className="min-w-[200px]">
                                        <GitGraphSidebar
                                            tree={conversationTree}
                                            currentPath={currentPath}
                                            onNodeSelect={handleNodeSelect}
                                            onScrollToMessage={handleScrollToMessage}
                                            isOpen={gitGraphOpen}
                                            onToggle={() => setGitGraphOpen(!gitGraphOpen)}
                                        />
                                    </ResizablePanel>
                                </>
                            )}
                        </ResizablePanelGroup>
                    </div>
                </>
            )}
        </div>
    );
}

interface MessageBubbleProps {
    message: Message;
    tree: ConversationTree;
    currentPath: string[];
    onBranchSelect: (nodeId: string, branchIndex: number) => void;
    expandThinking: boolean;
}

function MessageBubble({
    message,
    tree,
    currentPath,
    onBranchSelect,
    expandThinking
}: MessageBubbleProps) {
    const [isCopied, setIsCopied] = useState(false);
    const [isThinkingOpen, setIsThinkingOpen] = useState(expandThinking);

    // Get branch info for this message
    const nodeId = currentPath.find(id => {
        const node = tree.nodeMap.get(id);
        return node?.message?.id === message.id;
    });

    const node = nodeId ? tree.nodeMap.get(nodeId) : null;
    const parentNode = node?.parentId ? tree.nodeMap.get(node.parentId) : null;
    const hasBranches = parentNode && parentNode.children.length > 1;
    const currentBranchIndex = hasBranches
        ? parentNode.children.findIndex(c => c.id === nodeId)
        : 0;
    const totalBranches = hasBranches ? parentNode.children.length : 1;

    const role = message.author.role;
    const isUser = role === 'user';
    const isAssistant = role === 'assistant';
    const isSystem = role === 'system';
    const isTool = role === 'tool';
    const isVoice = isVoiceMessage(message);

    // Copy message content
    const handleCopy = useCallback(async () => {
        const text = extractTextContent(message);
        await navigator.clipboard.writeText(text);
        setIsCopied(true);
        setTimeout(() => setIsCopied(false), 2000);
    }, [message]);

    // Get icon for role
    const RoleIcon = useMemo(() => {
        switch (role) {
            case 'user': return User;
            case 'assistant': return Bot;
            case 'system': return Settings;
            case 'tool': return Wrench;
            default: return User;
        }
    }, [role]);

    return (
        <div
            id={`message-${nodeId || message.id}`}
            className={cn(
                'flex gap-3 transition-all duration-300',
                isUser && 'flex-row-reverse'
            )}
        >
            {/* Avatar */}
            <div className={cn(
                'shrink-0 w-8 h-8 rounded-full flex items-center justify-center',
                isUser && 'bg-primary text-primary-foreground',
                isAssistant && 'bg-muted',
                isSystem && 'bg-yellow-100 dark:bg-yellow-900',
                isTool && 'bg-muted'
            )}>
                <RoleIcon className="h-4 w-4" />
            </div>

            {/* Message Content */}
            <div className={cn(
                'flex-1 max-w-[80%] space-y-2',
                isUser && 'items-end'
            )}>
                {/* Branch Navigation */}
                {hasBranches && (
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-5 w-5"
                            disabled={currentBranchIndex === 0}
                            onClick={() => onBranchSelect(nodeId!, currentBranchIndex - 1)}
                        >
                            <ChevronLeft className="h-3 w-3" />
                        </Button>
                        <span className="flex items-center gap-1">
                            <GitBranch className="h-3 w-3" />
                            {currentBranchIndex + 1} / {totalBranches}
                        </span>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-5 w-5"
                            disabled={currentBranchIndex === totalBranches - 1}
                            onClick={() => onBranchSelect(nodeId!, currentBranchIndex + 1)}
                        >
                            <ChevronRight className="h-3 w-3" />
                        </Button>
                    </div>
                )}

                {/* Message Bubble */}
                <div className={cn(
                    'rounded-lg p-3',
                    isUser && 'bg-primary text-primary-foreground',
                    isAssistant && 'bg-muted',
                    isSystem && 'bg-yellow-50 dark:bg-yellow-950 border border-yellow-200 dark:border-yellow-800',
                    isTool && 'bg-muted border border-border'
                )}>
                    {/* Tool/System Label */}
                    {(isTool || isSystem) && (
                        <div className="flex items-center gap-2 mb-2 text-xs font-medium">
                            {isTool && (
                                <>
                                    {/* Check if this is an image generation tool */}
                                    {message.metadata?.image_gen_title ||
                                        (message.content.content_type === 'multimodal_text' &&
                                            ((message.content as { parts?: unknown[] }).parts || []).some(p =>
                                                p && typeof p === 'object' &&
                                                'metadata' in p &&
                                                ((p as { metadata?: { dalle?: unknown } }).metadata?.dalle ||
                                                    (p as { metadata?: { generation?: unknown } }).metadata?.generation)
                                            )
                                        ) ? (
                                        <Badge variant="outline" className="text-xs gap-1">
                                            <ImageIcon className="h-3 w-3" />
                                            Image Generation
                                        </Badge>
                                    ) : message.author.name && (
                                        <Badge variant="outline" className="text-xs">
                                            {message.author.name}
                                        </Badge>
                                    )}
                                </>
                            )}
                            {isSystem && <span className="text-yellow-600 dark:text-yellow-400">System</span>}
                        </div>
                    )}

                    {/* Thinking Content */}
                    {message.content.content_type === 'thoughts' && (
                        <ThinkingBlock
                            content={message.content as ThoughtsContent}
                            duration={message.metadata?.finished_duration_sec}
                            isOpen={isThinkingOpen || expandThinking}
                            onToggle={() => setIsThinkingOpen(!isThinkingOpen)}
                        />
                    )}

                    {/* Reasoning Recap */}
                    {message.content.content_type === 'reasoning_recap' && (
                        <div className="flex items-center gap-2 text-purple-600 dark:text-purple-400 text-sm italic">
                            <Brain className="h-4 w-4" />
                            {(message.content as { recap: string }).recap}
                        </div>
                    )}

                    {/* Regular Text Content */}
                    {(message.content.content_type === 'text' || message.content.content_type === 'multimodal_text') && (
                        <MessageContent
                            content={message.content as TextContent}
                            references={message.metadata?.content_references}
                            isUser={isUser}
                        />
                    )}

                    {/* Code Content */}
                    {message.content.content_type === 'code' && (
                        <CodeBlock content={message.content as CodeContent} />
                    )}

                    {/* Execution Output */}
                    {message.content.content_type === 'execution_output' && (
                        <div className="font-mono text-xs bg-black text-green-400 p-2 rounded overflow-x-auto">
                            <pre>{(message.content as { text: string }).text}</pre>
                        </div>
                    )}

                    {/* Computer Use Output */}
                    {message.content.content_type === 'computer_output' && (
                        <ComputerOutputBlock content={message.content as ComputerOutputContent} />
                    )}

                    {/* User Context */}
                    {message.content.content_type === 'user_editable_context' && (
                        <UserContextBlock content={message.content as UserEditableContextContent} />
                    )}

                    {/* Images in multimodal content */}
                    {(message.content.content_type === 'text' || message.content.content_type === 'multimodal_text') && (
                        <ImageGallery
                            content={message.content as TextContent}
                            imageGenTitle={message.metadata?.image_gen_title}
                        />
                    )}

                    {/* File Attachments */}
                    {message.metadata?.attachments && message.metadata.attachments.length > 0 && (
                        <Attachments attachments={message.metadata.attachments as Attachment[]} isUser={isUser} />
                    )}

                    {/* Web Search Results */}
                    {message.metadata?.search_result_groups && message.metadata.search_result_groups.length > 0 && (
                        <SearchResults groups={message.metadata.search_result_groups} />
                    )}
                </div>

                {/* Footer */}
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <div className="flex items-center gap-2">
                        {isVoice && (
                            <Badge variant="outline" className="text-[10px] h-4 gap-1 text-violet-600 dark:text-violet-400 border-violet-300 dark:border-violet-700">
                                <Mic className="h-2.5 w-2.5" />
                                Voice
                            </Badge>
                        )}
                        {message.create_time && (
                            <span className="flex items-center gap-1">
                                <Clock className="h-3 w-3" />
                                {format(new Date(message.create_time * 1000), 'h:mm a')}
                            </span>
                        )}
                        {message.metadata?.model_slug && isAssistant && (
                            <Badge variant="outline" className="text-[10px] h-4">
                                {message.metadata.model_slug}
                            </Badge>
                        )}
                    </div>

                    <TooltipProvider>
                        <Tooltip>
                            <TooltipTrigger>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-6 w-6"
                                    onClick={handleCopy}
                                >
                                    {isCopied ? (
                                        <Check className="h-3 w-3 text-green-500" />
                                    ) : (
                                        <Copy className="h-3 w-3" />
                                    )}
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent>Copy message</TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                </div>
            </div>
        </div>
    );
}

// Agentic Message Group Component
interface AgenticMessageGroupProps {
    messages: Message[];
    tree: ConversationTree;
    currentPath: string[];
    onBranchSelect: (nodeId: string, branchIndex: number) => void;
    expandThinking: boolean;
}

function AgenticMessageGroup({
    messages,
    tree,
    currentPath,
    onBranchSelect,
    expandThinking
}: AgenticMessageGroupProps) {
    const [isOpen, setIsOpen] = useState(false);

    // Compute summary information for the group
    const summary = useMemo(() => {
        const types: Record<string, number> = {};
        let totalDuration = 0;

        for (const message of messages) {
            const contentType = message.content.content_type;

            if (contentType === 'thoughts') {
                types['thinking'] = (types['thinking'] || 0) + 1;
                if (message.metadata?.finished_duration_sec) {
                    totalDuration += message.metadata.finished_duration_sec;
                }
            } else if (contentType === 'code') {
                types['code'] = (types['code'] || 0) + 1;
            } else if (contentType === 'execution_output') {
                types['execution'] = (types['execution'] || 0) + 1;
            } else if (contentType === 'tether_browsing_display' || contentType === 'tether_quote') {
                types['web search'] = (types['web search'] || 0) + 1;
            } else if (message.author.role === 'tool') {
                const toolName = message.author.name || 'tool';
                types[toolName] = (types[toolName] || 0) + 1;
            } else if (contentType === 'reasoning_recap') {
                types['reasoning'] = (types['reasoning'] || 0) + 1;
            } else {
                types['other'] = (types['other'] || 0) + 1;
            }
        }

        return { types, totalDuration, count: messages.length };
    }, [messages]);

    // Format summary text
    const summaryText = useMemo(() => {
        const parts = Object.entries(summary.types).map(([type, count]) =>
            count > 1 ? `${count} ${type}` : type
        );
        return parts.join(', ');
    }, [summary.types]);

    // Get node IDs for all messages in this group for scroll targeting
    const messageNodeIds = useMemo(() => {
        return messages.map(msg => {
            const nodeId = currentPath.find(id => {
                const node = tree.nodeMap.get(id);
                return node?.message?.id === msg.id;
            });
            return nodeId || msg.id;
        });
    }, [messages, currentPath, tree]);

    // Create data attribute with all message IDs for scroll targeting
    const dataMessageIds = messageNodeIds.join(',');

    return (
        <Collapsible open={isOpen} onOpenChange={setIsOpen}>
            <CollapsibleTrigger className="w-full" data-message-ids={dataMessageIds}>
                <div id={`message-${messageNodeIds[0]}`} className="flex gap-3 cursor-pointer group">
                    {/* Avatar */}
                    <div className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center bg-linear-to-br from-indigo-500 to-purple-500 text-white">
                        <Cog className="h-4 w-4" />
                    </div>

                    {/* Content */}
                    {/* <div className="flex-1"> */}
                    <div className="flex items-center gap-2 p-3 hover:bg-indigo-50 dark:hover:bg-indigo-950 border border-indigo-200 dark:border-indigo-800 rounded-lg transition-colors">
                        <span className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 flex-wrap">
                            <Sparkles className="h-4 w-4 shrink-0" />
                            <span className="text-sm font-medium whitespace-nowrap">
                                Agent processing
                            </span>
                            <Badge variant="secondary" className="text-xs shrink-0">
                                {summary.count} step{summary.count !== 1 ? 's' : ''}
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                                {summaryText}
                            </span>
                            {summary.totalDuration > 0 && (
                                <span className="text-xs text-muted-foreground whitespace-nowrap">
                                    ({formatDuration(summary.totalDuration)})
                                </span>
                            )}
                        </span>
                        <div className="ml-auto shrink-0">
                            {isOpen ? (
                                <ChevronUp className="h-4 w-4 text-muted-foreground" />
                            ) : (
                                <ChevronDown className="h-4 w-4 text-muted-foreground" />
                            )}
                        </div>
                    </div>
                    {/* </div> */}
                </div>
            </CollapsibleTrigger>
            <CollapsibleContent>
                <div className="mt-2 ml-11 space-y-2 pl-4 border-l-2 border-indigo-200 dark:border-indigo-800">
                    {messages.map((message) => (
                        <MessageBubble
                            key={message.id}
                            message={message}
                            tree={tree}
                            currentPath={currentPath}
                            onBranchSelect={onBranchSelect}
                            expandThinking={expandThinking}
                        />
                    ))}
                </div>
            </CollapsibleContent>
        </Collapsible>
    );
}

// Thinking Block Component
interface ThinkingBlockProps {
    content: ThoughtsContent;
    duration?: number;
    isOpen: boolean;
    onToggle: () => void;
}

function ThinkingBlock({ content, duration, isOpen, onToggle }: ThinkingBlockProps) {
    return (
        <Collapsible open={isOpen} onOpenChange={onToggle}>
            <CollapsibleTrigger>
                <Button
                    variant="ghost"
                    className="w-full justify-between p-2 h-auto hover:bg-purple-100 dark:hover:bg-purple-900"
                >
                    <span className="flex items-center gap-2 text-purple-600 dark:text-purple-400">
                        <Brain className="h-4 w-4" />
                        <span className="text-sm">
                            Thinking
                            {duration && ` for ${formatDuration(duration)}`}
                        </span>
                    </span>
                    {isOpen ? (
                        <ChevronUp className="h-4 w-4" />
                    ) : (
                        <ChevronDown className="h-4 w-4" />
                    )}
                </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
                <div className="mt-2 space-y-2 pl-6 border-l-2 border-purple-200 dark:border-purple-800">
                    {content.thoughts?.map((thought, idx) => (
                        <div key={idx} className="text-sm">
                            {thought.summary && (
                                <p className="font-medium text-purple-600 dark:text-purple-400 mb-1">
                                    {thought.summary}
                                </p>
                            )}
                            <p className="text-muted-foreground whitespace-pre-wrap">
                                {thought.content}
                            </p>
                        </div>
                    ))}
                </div>
            </CollapsibleContent>
        </Collapsible>
    );
}

// Message Content Component
interface MessageContentProps {
    content: TextContent;
    references?: ContentReference[];
    isUser: boolean;
}

// Parse citation patterns and replace with linked references
// ChatGPT wraps citations with Private Use Area characters:
// U+E200 at start, U+E202 between parts, U+E201 at end
interface CitationInfo {
    id: string;
    url: string;
    title: string;
    type: 'web' | 'file' | 'image' | 'product' | 'github' | 'nav_list' | 'image_group' | 'entity';
    images?: ImageItem[];  // For image citations
    product?: ProductInfo;  // For product citations
    renderAs?: 'hero' | 'block';  // For product citations
    snippet?: string;  // Code snippet for GitHub citations
    attribution?: string;  // Source attribution (e.g., "github.com")
    // Nav list fields
    navListItems?: NavListItem[];
    // Image group fields
    imageGroupImages?: ImageGroupImage[];
    imageGroupLayout?: 'carousel' | 'grid';
    imageGroupAspectRatio?: string;
    // Entity fields
    entityType?: 'people' | 'place' | 'organization' | string;
    entityName?: string;
}

interface ExtractCitationsResult {
    processedText: string;
    citations: Map<string, CitationInfo>;
    imageCitations: CitationInfo[];  // Separate list for image galleries (rendered separately)
    navListCitations: CitationInfo[];  // Nav list citations (rendered at top of message)
    imageGroupCitations: CitationInfo[];  // Image group citations (rendered inline)
}

function extractCitations(text: string, references?: ContentReference[]): ExtractCitationsResult {
    const citations = new Map<string, CitationInfo>();
    const imageCitations: CitationInfo[] = [];
    const navListCitations: CitationInfo[] = [];
    const imageGroupCitations: CitationInfo[] = [];
    let citationIndex = 0;

    // Normalize special unicode characters that might differ between text and matched_text
    // U+2011 (non-breaking hyphen) -> U+002D (hyphen-minus)
    // U+2019 (right single quotation) stays as is (common in text)
    const normalizeForLookup = (str: string): string => {
        return str.replace(/\u2011/g, '-')
            .replace(/[\uE200-\uE2FF]/g, ''); // Also strip PUA chars for lookup
    };

    // Build a map of matched_text -> reference info (with multiple key variants for matching)
    const refMap = new Map<string, ContentReference>();
    if (references) {
        for (const ref of references) {
            if (ref.matched_text) {
                // Store with original matched_text
                refMap.set(ref.matched_text, ref);
                // Store with PUA characters stripped
                const cleaned = ref.matched_text.replace(/[\uE200-\uE2FF]/g, '');
                if (cleaned !== ref.matched_text) {
                    refMap.set(cleaned, ref);
                }
                // Store with normalized characters (for unicode hyphen differences)
                const normalized = normalizeForLookup(ref.matched_text);
                if (normalized !== ref.matched_text && normalized !== cleaned) {
                    refMap.set(normalized, ref);
                }
            }
        }
    }

    // Pattern for image citations: iturn0image0 or iturn0image4turn0image5... (concatenated)
    // The 'i' prefix indicates image, followed by turnNimageM patterns
    // Can be wrapped with PUA characters U+E200-U+E2FF range
    const imageCitationPatternWithPUA = /[\uE200-\uE2FF](i[\uE200-\uE2FF]?(?:turn\d+image\d+[\uE200-\uE2FF]?)+)[\uE200-\uE2FF]/g;
    const imageCitationPatternClean = /i(turn\d+image\d+(?:turn\d+image\d+)*)/g;

    // Pattern for product citations: product{...json...}
    // Can be wrapped with PUA characters U+E200-U+E2FF range
    const productCitationPatternWithPUA = /[\uE200-\uE2FF](product[\uE200-\uE2FF]?\{[^}]+\})[\uE200-\uE2FF]/g;
    const productCitationPatternClean = /product\{[^}]+\}/g;

    // Citation patterns now include optional line number suffix: L<start>-L<end>
    // PUA characters can appear anywhere: at start, between parts (cite/turn), before line numbers, at end
    // Format: [PUA?]cite[PUA?]turn<N>(view|search|news|file)<M>[PUA?]L<start>-L<end>[PUA?]
    const citationPatternWithPUA = /[\uE200-\uE2FF]?((?:file)?cite[\uE200-\uE2FF]?(?:turn\d+(?:view|search|news|file)\d+[\uE200-\uE2FF]?(?:L\d+(?:-L\d+)?)?[\uE200-\uE2FF]?)+)/g;
    const citationPatternClean = /((?:file)?cite(?:turn\d+(?:view|search|news|file)\d+(?:L\d+(?:-L\d+)?)?)+)/g;

    // Deep research citation pattern: 【number†line_range】 format (e.g., 【14†L50-L58】)
    // The dagger character (†) separates the source number from the line range
    // These are used in GitHub code references from deep research
    const deepResearchCitationPattern = /【(\d+†[^】]+)】/g;

    // PUA character patterns (U+E200 start, U+E202 separator, U+E201 end):
    // Nav list pattern: \uE200navlist\uE202TITLE\uE202turn0newsN,...\uE201
    // These display article carousels at the start of a message
    const navListPatternWithPUA = /\uE200navlist\uE202([^\uE201]+)\uE201/g;

    // Image group pattern: \uE200image_group\uE202{JSON}\uE201
    // These display image carousels inline
    const imageGroupPatternWithPUA = /\uE200image_group\uE202(\{[^}]+\})\uE201/g;

    // Entity pattern: \uE200entity\uE202["type","name",index]\uE201
    // These are inline entity references (people, places, organizations)
    const entityPatternWithPUA = /\uE200entity\uE202\["([^"]+)","([^"]+)",\d+\]\uE201/g;

    // Fallback clean patterns (without PUA, for edge cases)
    const navListPatternClean = /navlist([^]+?)turn\d+news\d+(?:,turn\d+news\d+)*/g;
    const imageGroupPatternClean = /image_group(\{[^}]+\})/g;
    const entityPatternClean = /entity\["([^"]+)","([^"]+)",\d+\]/g;

    let result = text;

    // Process product citations with PUA first
    result = result.replace(productCitationPatternWithPUA, (match, content) => {
        const cleanContent = content.replace(/[\uE200-\uE2FF]/g, '');
        const ref = refMap.get(match) || refMap.get(cleanContent);

        if (ref && ref.type === 'product' && ref.product) {
            const citationId = `prod-${citationIndex++}`;
            const citationInfo: CitationInfo = {
                id: citationId,
                url: ref.product.url || '',
                title: ref.product.title || 'Product',
                type: 'product',
                product: ref.product,
                renderAs: ref.render_as
            };
            citations.set(citationId, citationInfo);

            return `【${citationId}】`;
        }

        return '';
    });

    // Process clean product citations
    result = result.replace(productCitationPatternClean, (match) => {
        const ref = refMap.get(match);

        if (ref && ref.type === 'product' && ref.product) {
            const citationId = `prod-${citationIndex++}`;
            const citationInfo: CitationInfo = {
                id: citationId,
                url: ref.product.url || '',
                title: ref.product.title || 'Product',
                type: 'product',
                product: ref.product,
                renderAs: ref.render_as
            };
            citations.set(citationId, citationInfo);

            // Return a placeholder for the product card
            return `【${citationId}】`;
        }

        // If no matching reference found, just remove the marker
        return '';
    });

    // Process image citations with PUA characters first
    result = result.replace(imageCitationPatternWithPUA, (match, content) => {
        const cleanContent = 'i' + content.replace(/[\uE200-\uE2FF]/g, '').replace(/^i/, '');
        const ref = refMap.get(match) || refMap.get(cleanContent);

        if (ref && ref.type === 'image_v2' && ref.images && ref.images.length > 0) {
            const citationId = `img-${citationIndex++}`;
            // For image_v2 type, images are ImageItem[]
            const firstImage = ref.images[0] as ImageItem;
            const imageItems = ref.images as ImageItem[];
            const citationInfo: CitationInfo = {
                id: citationId,
                url: firstImage.url || '',
                title: firstImage.title || 'Image',
                type: 'image',
                images: imageItems
            };
            citations.set(citationId, citationInfo);
            imageCitations.push(citationInfo);

            return `【${citationId}】`;
        }

        return '';
    });

    // Process clean image citations
    result = result.replace(imageCitationPatternClean, (match) => {
        const ref = refMap.get(match);

        if (ref && ref.type === 'image_v2' && ref.images && ref.images.length > 0) {
            const citationId = `img-${citationIndex++}`;
            // For image_v2 type, images are ImageItem[]
            const firstImage = ref.images[0] as ImageItem;
            const imageItems = ref.images as ImageItem[];
            const citationInfo: CitationInfo = {
                id: citationId,
                url: firstImage.url || '',
                title: firstImage.title || 'Image',
                type: 'image',
                images: imageItems
            };
            citations.set(citationId, citationInfo);
            imageCitations.push(citationInfo);

            // Return a placeholder for the image gallery
            return `【${citationId}】`;
        }

        // If no matching reference found, just remove the marker
        return '';
    });

    const processMatch = (match: string, cleanMatch: string): string => {
        const ref = refMap.get(match) || refMap.get(cleanMatch);
        const citationId = `cite-${citationIndex++}`;

        let url = '';
        let title = '';
        const isFile = cleanMatch.startsWith('filecite');

        if (ref) {
            // For file citations, use the name field directly
            if (isFile && ref.name) {
                title = ref.name;
                url = ref.cloud_doc_url || '';
            } else if (ref.items && ref.items.length > 0) {
                url = ref.items[0].url;
                title = ref.items[0].title || ref.items[0].attribution || '';
            } else if (ref.safe_urls && ref.safe_urls.length > 0) {
                url = ref.safe_urls[0];
                title = ref.title || ref.url || '';
            } else if (ref.url) {
                url = ref.url;
                title = ref.title || '';
            } else if (ref.name) {
                // Fallback to name field for any reference type
                title = ref.name;
            }
        }

        citations.set(citationId, {
            id: citationId,
            url,
            title: title || (isFile ? 'File reference' : 'Source'),
            type: isFile ? 'file' : 'web'
        });

        // Return a placeholder that won't be modified by markdown parser
        return `【${citationId}】`;
    };

    // Process citations with PUA characters first
    result = result.replace(citationPatternWithPUA, (match, content) => {
        const cleanContent = content.replace(/[\uE200-\uE2FF]/g, '');
        return processMatch(match, cleanContent);
    });

    // Then process clean citation patterns
    result = result.replace(citationPatternClean, (match) => {
        return processMatch(match, match);
    });

    // Process deep research citations (【number†line_range】 format)
    // These are typically GitHub code references with rich metadata
    result = result.replace(deepResearchCitationPattern, (_, content) => {
        const fullMatch = `【${content}】`;
        const ref = refMap.get(fullMatch);

        if (ref) {
            const citationId = `cite-${citationIndex++}`;
            let url = ref.url || '';
            let title = ref.title || '';

            // Handle webpage_extended type (GitHub code references)
            if (ref.type === 'webpage_extended') {
                title = ref.title || '';
                url = ref.url || '';
            }

            // Parse line range from the citation (e.g., "14†L50-L58")
            const lineMatch = content.match(/L(\d+)(?:-L(\d+))?/);
            const lineInfo = lineMatch
                ? (lineMatch[2] ? `L${lineMatch[1]}-${lineMatch[2]}` : `L${lineMatch[1]}`)
                : '';

            // If title doesn't include line info and we have line info, append it
            if (lineInfo && title && !title.includes('L')) {
                title = `${title}:${lineInfo}`;
            }

            citations.set(citationId, {
                id: citationId,
                url,
                title: title || 'Source',
                snippet: ref.snippet,
                attribution: ref.attribution,
                type: url.includes('github.com') ? 'github' : 'web'
            });

            return `【${citationId}】`;
        }

        // If no reference found, keep the original citation but without brackets
        // so markdown doesn't try to parse it
        return `[${content}]`;
    });

    // Process nav list citations with PUA characters (article carousels at start of message)
    result = result.replace(navListPatternWithPUA, (match) => {
        // Try multiple lookup variations due to unicode character differences
        const ref = refMap.get(match) || refMap.get(normalizeForLookup(match));

        if (ref && ref.type === 'nav_list' && ref.items && ref.items.length > 0) {
            const citationId = `navlist-${citationIndex++}`;
            const navItems = ref.items as NavListItem[];

            const citationInfo: CitationInfo = {
                id: citationId,
                url: '',
                title: ref.title || 'News Roundup',
                type: 'nav_list',
                navListItems: navItems
            };
            citations.set(citationId, citationInfo);
            navListCitations.push(citationInfo);

            return `【${citationId}】`;
        }

        // Remove unmatched navlist patterns
        return '';
    });

    // Process clean nav list patterns (fallback)
    result = result.replace(navListPatternClean, (match) => {
        const ref = refMap.get(match) || refMap.get(normalizeForLookup(match));

        if (ref && ref.type === 'nav_list' && ref.items && ref.items.length > 0) {
            const citationId = `navlist-${citationIndex++}`;
            const navItems = ref.items as NavListItem[];

            const citationInfo: CitationInfo = {
                id: citationId,
                url: '',
                title: ref.title || 'News Roundup',
                type: 'nav_list',
                navListItems: navItems
            };
            citations.set(citationId, citationInfo);
            navListCitations.push(citationInfo);

            return `【${citationId}】`;
        }

        return '';
    });

    // Process image group citations with PUA characters (image carousels inline)
    result = result.replace(imageGroupPatternWithPUA, (match) => {
        // Try multiple lookup variations due to unicode character differences
        const ref = refMap.get(match) || refMap.get(normalizeForLookup(match));

        if (ref && ref.type === 'image_group' && ref.images && ref.images.length > 0) {
            const citationId = `imggroup-${citationIndex++}`;
            const groupImages = ref.images as ImageGroupImage[];

            const citationInfo: CitationInfo = {
                id: citationId,
                url: '',
                title: 'Related Images',
                type: 'image_group',
                imageGroupImages: groupImages,
                imageGroupLayout: ref.layout || 'carousel',
                imageGroupAspectRatio: ref.aspect_ratio
            };
            citations.set(citationId, citationInfo);
            imageGroupCitations.push(citationInfo);

            return `【${citationId}】`;
        }

        // Remove unmatched image_group patterns
        return '';
    });

    // Process clean image group patterns (fallback)
    result = result.replace(imageGroupPatternClean, (match) => {
        const ref = refMap.get(match) || refMap.get(normalizeForLookup(match));

        if (ref && ref.type === 'image_group' && ref.images && ref.images.length > 0) {
            const citationId = `imggroup-${citationIndex++}`;
            const groupImages = ref.images as ImageGroupImage[];

            const citationInfo: CitationInfo = {
                id: citationId,
                url: '',
                title: 'Related Images',
                type: 'image_group',
                imageGroupImages: groupImages,
                imageGroupLayout: ref.layout || 'carousel',
                imageGroupAspectRatio: ref.aspect_ratio
            };
            citations.set(citationId, citationInfo);
            imageGroupCitations.push(citationInfo);

            return `【${citationId}】`;
        }

        return '';
    });

    // Process entity citations with PUA characters (inline styled text)
    result = result.replace(entityPatternWithPUA, (match, entityType: string, entityName: string) => {
        const ref = refMap.get(match) || refMap.get(normalizeForLookup(match));

        // If we have a reference with alt text, use it
        if (ref && ref.type === 'alt_text' && ref.alt) {
            const citationId = `entity-${citationIndex++}`;

            const citationInfo: CitationInfo = {
                id: citationId,
                url: '',
                title: ref.alt,
                type: 'entity',
                entityType: entityType,
                entityName: ref.alt
            };
            citations.set(citationId, citationInfo);

            return `【${citationId}】`;
        }

        // Fallback: just extract the entity name from the pattern
        const citationId = `entity-${citationIndex++}`;
        const citationInfo: CitationInfo = {
            id: citationId,
            url: '',
            title: entityName,
            type: 'entity',
            entityType: entityType,
            entityName: entityName
        };
        citations.set(citationId, citationInfo);

        return `【${citationId}】`;
    });

    // Process clean entity patterns (fallback)
    result = result.replace(entityPatternClean, (match, entityType: string, entityName: string) => {
        const ref = refMap.get(match) || refMap.get(normalizeForLookup(match));

        if (ref && ref.type === 'alt_text' && ref.alt) {
            const citationId = `entity-${citationIndex++}`;

            const citationInfo: CitationInfo = {
                id: citationId,
                url: '',
                title: ref.alt,
                type: 'entity',
                entityType: entityType,
                entityName: ref.alt
            };
            citations.set(citationId, citationInfo);

            return `【${citationId}】`;
        }

        const citationId = `entity-${citationIndex++}`;
        const citationInfo: CitationInfo = {
            id: citationId,
            url: '',
            title: entityName,
            type: 'entity',
            entityType: entityType,
            entityName: entityName
        };
        citations.set(citationId, citationInfo);

        return `【${citationId}】`;
    });

    return { processedText: result, citations, imageCitations, navListCitations, imageGroupCitations };
}

// Convert ChatGPT LaTeX delimiters to standard math delimiters
// ChatGPT uses:
// - \[...\] for display math (with backslash)
// - \(...\) for inline math (with backslash)
// These are standard LaTeX delimiters, not bare brackets/parentheses
function convertLatexDelimiters(text: string): string {
    let result = text;

    // Handle display math: \[...\] -> $$...$$
    // The $$ must be on its own paragraph for remark-math to recognize it
    result = result.replace(/\\\[([\s\S]*?)\\\]/g, (_, content) => {
        // Normalize newlines inside the math content
        const normalizedContent = content.trim().replace(/\n+/g, '\n');
        return `\n\n$$\n${normalizedContent}\n$$\n\n`;
    });

    // Handle inline math: \(...\) -> $...$
    result = result.replace(/\\\(([\s\S]*?)\\\)/g, (_, content) => `$${content.trim()}$`);

    // Clean up excessive newlines (more than 3)
    result = result.replace(/\n{4,}/g, '\n\n\n');

    return result;
}

// Citation Badge Component
interface CitationBadgeProps {
    citation: CitationInfo;
}

function CitationBadge({ citation }: CitationBadgeProps) {
    const displayTitle = citation.title.slice(0, 30) + (citation.title.length > 30 ? '…' : '');

    // Determine the icon based on citation type
    const getIcon = () => {
        switch (citation.type) {
            case 'file':
                return <FileText className="h-3.5 w-3.5 shrink-0" />;
            case 'github':
                return <FileCode className="h-3.5 w-3.5 shrink-0" />;
            default:
                return <Globe className="h-3.5 w-3.5 shrink-0" />;
        }
    };

    // Style variations for GitHub citations
    const isGitHub = citation.type === 'github';
    const badgeClasses = isGitHub
        ? "inline-flex items-center gap-1 h-[22px] px-2 mx-0.5 text-[10px] leading-[13px] rounded-xl bg-gray-800 dark:bg-gray-700 hover:bg-gray-700 dark:hover:bg-gray-600 text-gray-100 no-underline align-middle"
        : "inline-flex items-center gap-1 h-[22px] px-2 mx-0.5 text-[10px] leading-[13px] rounded-xl bg-muted hover:bg-muted/80 text-foreground/80 hover:text-foreground no-underline align-middle";

    if (citation.url) {
        // For GitHub citations with snippets, wrap in tooltip
        if (isGitHub && citation.snippet) {
            return (
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger>
                            <a
                                href={citation.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={badgeClasses}
                            >
                                {getIcon()}
                                <span className="truncate max-w-[120px]">{displayTitle}</span>
                            </a>
                        </TooltipTrigger>
                        <TooltipContent
                            className="max-w-[400px] p-0 bg-gray-900 border-gray-700 shadow-xl rounded-lg overflow-hidden"
                            arrowClassName="bg-gray-900 fill-gray-900"
                        >
                            <div className="flex items-center gap-2 px-3 py-1.5 bg-gray-800 border-b border-gray-700 text-xs text-gray-100">
                                <FileCode className="h-3.5 w-3.5" />
                                <span className="font-medium truncate">{citation.title}</span>
                            </div>
                            <pre className="p-3 text-[11px] leading-4 overflow-x-auto whitespace-pre-wrap break-all text-gray-100 bg-gray-900">
                                <code>{citation.snippet}</code>
                            </pre>
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            );
        }

        return (
            <a
                href={citation.url}
                target="_blank"
                rel="noopener noreferrer"
                title={citation.title}
                className={badgeClasses}
            >
                {getIcon()}
                <span className="truncate max-w-[120px]">{displayTitle}</span>
            </a>
        );
    }

    // No URL - show as non-clickable badge
    return (
        <span className="inline-flex items-center gap-1 h-[22px] px-2 mx-0.5 text-[10px] leading-[13px] rounded-xl bg-muted/50 text-foreground/60 align-middle">
            {citation.type === 'file' ? (
                <Paperclip className="h-3.5 w-3.5 shrink-0" />
            ) : (
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate max-w-[120px]">{displayTitle}</span>
        </span>
    );
}

// Image Citation Gallery Component
interface ImageCitationGalleryProps {
    images: ImageItem[];
}

function ImageCitationGallery({ images }: ImageCitationGalleryProps) {
    if (!images || images.length === 0) return null;

    return (
        <div className="flex flex-wrap gap-2 my-3">
            {images.map((image, index) => (
                <a
                    key={index}
                    href={image.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group relative rounded-lg overflow-hidden border border-border hover:border-primary/50 transition-colors"
                    title={image.title}
                >
                    <img
                        src={image.thumbnail_url}
                        alt={image.title}
                        className="h-24 w-auto object-cover"
                        loading="lazy"
                        onError={(e) => {
                            // Hide broken images
                            (e.target as HTMLImageElement).style.display = 'none';
                        }}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                    <div className="absolute bottom-0 left-0 right-0 p-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                        <p className="text-[10px] text-white truncate leading-tight">
                            {image.title}
                        </p>
                        {image.attribution && (
                            <p className="text-[9px] text-white/70 truncate leading-tight">
                                {image.attribution}
                            </p>
                        )}
                    </div>
                </a>
            ))}
        </div>
    );
}

// Product Card Component
interface ProductCardProps {
    product: ProductInfo;
    renderAs?: 'hero' | 'block';
}

function ProductCard({ product, renderAs = 'block' }: ProductCardProps) {
    const imageUrl = product.image_urls?.[0];
    const isHero = renderAs === 'hero';

    return (
        <a
            href={product.url}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
                "flex gap-4 my-3 p-4 rounded-xl border border-border hover:border-primary/50 bg-muted/30 hover:bg-muted/50 no-underline transition-colors",
                isHero && "flex-col sm:flex-row"
            )}
        >
            {imageUrl && (
                <div className={cn(
                    "shrink-0 rounded-lg overflow-hidden bg-background",
                    isHero ? "w-full sm:w-40 h-32 sm:h-auto" : "w-20 h-20"
                )}>
                    <img
                        src={imageUrl}
                        alt={product.title}
                        className="w-full h-full object-contain"
                        loading="lazy"
                        onError={(e) => {
                            (e.target as HTMLImageElement).style.display = 'none';
                        }}
                    />
                </div>
            )}
            <div className="flex-1 min-w-0">
                <h4 className={cn(
                    "font-semibold text-foreground line-clamp-2",
                    isHero ? "text-base" : "text-sm"
                )}>
                    {product.title}
                </h4>
                {product.merchants && (
                    <p className="text-xs text-muted-foreground mt-0.5">
                        {product.merchants}
                    </p>
                )}
                {product.price && (
                    <p className={cn(
                        "font-bold text-primary mt-1",
                        isHero ? "text-lg" : "text-sm"
                    )}>
                        {product.price}
                    </p>
                )}
                {product.rating && (
                    <div className="flex items-center gap-1 mt-1">
                        <span className="text-yellow-500">★</span>
                        <span className="text-xs text-muted-foreground">
                            {product.rating}
                            {product.num_reviews && ` (${product.num_reviews} reviews)`}
                        </span>
                    </div>
                )}
            </div>
            <div className="shrink-0 self-center">
                <ExternalLink className="h-4 w-4 text-muted-foreground" />
            </div>
        </a>
    );
}

// Nav List Gallery Component (Article Carousel)
interface NavListGalleryProps {
    items: NavListItem[];
    title?: string;
}

function NavListGallery({ items, title }: NavListGalleryProps) {
    if (!items || items.length === 0) return null;

    const formatDate = (timestamp?: number) => {
        if (!timestamp) return null;
        try {
            return format(new Date(timestamp * 1000), 'MMM d, yyyy');
        } catch {
            return null;
        }
    };

    return (
        <div className="my-4">
            {title && (
                <h4 className="text-sm font-semibold text-foreground mb-2 flex items-center gap-2">
                    <Globe className="h-4 w-4 text-primary" />
                    {title}
                </h4>
            )}
            <div className="flex gap-3 overflow-x-auto pb-2 -mx-2 px-2 snap-x snap-mandatory scrollbar-thin scrollbar-thumb-muted scrollbar-track-transparent">
                {items.map((item, index) => (
                    <a
                        key={index}
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group flex-shrink-0 w-64 snap-start rounded-lg border border-border hover:border-primary/50 bg-muted/30 hover:bg-muted/50 overflow-hidden no-underline transition-colors"
                    >
                        {item.thumbnail_url && (
                            <div className="relative h-32 w-full overflow-hidden bg-muted">
                                <img
                                    src={item.thumbnail_url}
                                    alt={item.title}
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                    loading="lazy"
                                    onError={(e) => {
                                        (e.target as HTMLImageElement).style.display = 'none';
                                    }}
                                />
                            </div>
                        )}
                        <div className="p-3">
                            <h5 className="text-sm font-medium text-foreground line-clamp-2 leading-tight">
                                {item.title}
                            </h5>
                            <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                                <span className="truncate">{item.attribution}</span>
                                {item.pub_date && (
                                    <>
                                        <span>•</span>
                                        <span className="shrink-0">{formatDate(item.pub_date)}</span>
                                    </>
                                )}
                            </div>
                        </div>
                    </a>
                ))}
            </div>
        </div>
    );
}

// Image Group Gallery Component (Inline Image Carousel)
interface ImageGroupGalleryProps {
    images: ImageGroupImage[];
    layout?: 'carousel' | 'grid';
}

function ImageGroupGallery({ images, layout = 'carousel' }: ImageGroupGalleryProps) {
    if (!images || images.length === 0) return null;

    const isGrid = layout === 'grid';

    return (
        <div className={cn(
            "my-3",
            isGrid
                ? "grid grid-cols-2 sm:grid-cols-3 gap-2"
                : "flex gap-2 overflow-x-auto pb-2 -mx-2 px-2 snap-x snap-mandatory scrollbar-thin scrollbar-thumb-muted scrollbar-track-transparent"
        )}>
            {images.map((img, index) => (
                <a
                    key={index}
                    href={img.image_result.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(
                        "group relative rounded-lg overflow-hidden border border-border hover:border-primary/50 bg-muted transition-colors",
                        !isGrid && "flex-shrink-0 snap-start"
                    )}
                    title={img.image_result.title}
                >
                    <img
                        src={img.image_result.thumbnail_url || img.image_result.content_url}
                        alt={img.image_result.title}
                        className={cn(
                            "object-cover transition-transform duration-300 group-hover:scale-105",
                            isGrid ? "w-full aspect-square" : "h-28 w-auto min-w-28"
                        )}
                        loading="lazy"
                        onError={(e) => {
                            (e.target as HTMLImageElement).style.display = 'none';
                        }}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                    <div className="absolute bottom-0 left-0 right-0 p-2 opacity-0 group-hover:opacity-100 transition-opacity">
                        <p className="text-[10px] text-white line-clamp-2 leading-tight">
                            {img.image_result.title}
                        </p>
                        {img.image_result.show_url && (
                            <p className="text-[9px] text-white/70 truncate mt-0.5 flex items-center gap-1">
                                <ExternalLink className="h-2.5 w-2.5" />
                                {new URL(img.image_result.url).hostname}
                            </p>
                        )}
                    </div>
                </a>
            ))}
        </div>
    );
}

// Entity Badge Component (Inline styled text for people, places, organizations)
interface EntityBadgeProps {
    name: string;
    type?: string;
}

function EntityBadge({ name, type }: EntityBadgeProps) {
    // Different styling based on entity type
    const getStyles = () => {
        switch (type) {
            case 'people':
                return 'text-blue-600 dark:text-blue-400 font-medium';
            case 'place':
                return 'text-green-600 dark:text-green-400 font-medium';
            case 'organization':
                return 'text-purple-600 dark:text-purple-400 font-medium';
            default:
                return 'text-primary font-medium';
        }
    };

    return (
        <span className={getStyles()}>
            {name}
        </span>
    );
}

function MessageContent({ content, references, isUser }: MessageContentProps) {
    const rawText = content.parts?.map(p => {
        if (typeof p === 'string') return p;
        if (p && typeof p === 'object' && 'content_type' in p && p.content_type === 'audio_transcription' && 'text' in p) {
            return (p as { text: string }).text;
        }
        return '';
    }).filter(t => t.length > 0).join('\n') || '';

    // Process text: convert LaTeX delimiters, then extract citations
    const withLatex = convertLatexDelimiters(rawText);
    const { processedText, citations } = extractCitations(withLatex, references);

    // Custom text renderer to handle citation placeholders (regular, image, product, nav_list, image_group, entity)
    const renderTextWithCitations = (text: string | React.ReactNode): React.ReactNode => {
        if (typeof text !== 'string') return text;

        // Match cite-N, img-N, prod-N, navlist-N, imggroup-N, and entity-N patterns
        const citationPattern = /【((?:cite|img|prod|navlist|imggroup|entity)-\d+)】/g;
        const parts: React.ReactNode[] = [];
        let lastIndex = 0;
        let match;

        while ((match = citationPattern.exec(text)) !== null) {
            // Add text before the citation
            if (match.index > lastIndex) {
                parts.push(text.slice(lastIndex, match.index));
            }

            // Add the citation badge, image gallery, product card, nav list, image group, or entity
            const citationId = match[1];
            const citation = citations.get(citationId);
            if (citation) {
                if (citation.type === 'image' && citation.images) {
                    // Render image gallery inline
                    parts.push(<ImageCitationGallery key={citationId} images={citation.images} />);
                } else if (citation.type === 'product' && citation.product) {
                    // Render product card inline
                    parts.push(<ProductCard key={citationId} product={citation.product} renderAs={citation.renderAs} />);
                } else if (citation.type === 'nav_list' && citation.navListItems) {
                    // Render nav list (article carousel)
                    parts.push(<NavListGallery key={citationId} items={citation.navListItems} title={citation.title} />);
                } else if (citation.type === 'image_group' && citation.imageGroupImages) {
                    // Render image group carousel
                    parts.push(<ImageGroupGallery key={citationId} images={citation.imageGroupImages} layout={citation.imageGroupLayout} />);
                } else if (citation.type === 'entity' && citation.entityName) {
                    // Render entity as styled inline text
                    parts.push(<EntityBadge key={citationId} name={citation.entityName} type={citation.entityType} />);
                } else {
                    parts.push(<CitationBadge key={citationId} citation={citation} />);
                }
            }

            lastIndex = match.index + match[0].length;
        }

        // Add remaining text
        if (lastIndex < text.length) {
            parts.push(text.slice(lastIndex));
        }

        return parts.length > 0 ? parts : text;
    };

    return (
        <div className={cn(
            'prose prose-sm max-w-none',
            isUser ? 'prose-invert' : 'dark:prose-invert'
        )}>
            <ReactMarkdown
                remarkPlugins={[remarkGfm, remarkMath]}
                rehypePlugins={[rehypeKatex, rehypeHighlight]}
                components={{
                    pre: ({ children }) => (
                        <pre className="bg-zinc-900 dark:bg-zinc-900 rounded-lg p-4 overflow-x-auto my-2 text-sm">
                            {children}
                        </pre>
                    ),
                    code: ({ className, children }) => {
                        const isInline = !className;
                        return isInline ? (
                            <code className="bg-black/10 dark:bg-white/10 rounded px-1.5 py-0.5 text-sm font-mono">
                                {children}
                            </code>
                        ) : (
                            <code className={cn(className, 'text-sm')}>{children}</code>
                        );
                    },
                    a: ({ href, children }) => (
                        <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary hover:underline inline-flex items-center gap-1"
                        >
                            {children}
                            <ExternalLink className="h-3 w-3" />
                        </a>
                    ),
                    // Custom paragraph renderer to handle citations
                    p: ({ children }) => (
                        <p>{React.Children.map(children, child => {
                            if (typeof child === 'string') {
                                return renderTextWithCitations(child);
                            }
                            return child;
                        })}</p>
                    ),
                    // Custom list item renderer to handle citations
                    li: ({ children }) => (
                        <li>{React.Children.map(children, child => {
                            if (typeof child === 'string') {
                                return renderTextWithCitations(child);
                            }
                            return child;
                        })}</li>
                    ),
                    table: ({ children }) => (
                        <div className="overflow-x-auto my-2">
                            <table className="min-w-full border-collapse border border-border">
                                {children}
                            </table>
                        </div>
                    ),
                    th: ({ children }) => (
                        <th className="border border-border bg-muted px-3 py-2 text-left font-semibold">
                            {React.Children.map(children, child => {
                                if (typeof child === 'string') {
                                    return renderTextWithCitations(child);
                                }
                                return child;
                            })}
                        </th>
                    ),
                    td: ({ children }) => (
                        <td className="border border-border px-3 py-2">
                            {React.Children.map(children, child => {
                                if (typeof child === 'string') {
                                    return renderTextWithCitations(child);
                                }
                                return child;
                            })}
                        </td>
                    ),
                    blockquote: ({ children }) => (
                        <blockquote className="border-l-4 border-primary pl-4 italic my-2 text-muted-foreground">
                            {React.Children.map(children, child => {
                                if (typeof child === 'string') {
                                    return renderTextWithCitations(child);
                                }
                                return child;
                            })}
                        </blockquote>
                    ),
                    ul: ({ children }) => (
                        <ul className="list-disc list-inside my-2 space-y-1">
                            {children}
                        </ul>
                    ),
                    ol: ({ children }) => (
                        <ol className="list-decimal list-inside my-2 space-y-1">
                            {children}
                        </ol>
                    ),
                    h1: ({ children }) => (
                        <h1 className="text-2xl font-bold mt-4 mb-2">{children}</h1>
                    ),
                    h2: ({ children }) => (
                        <h2 className="text-xl font-bold mt-3 mb-2">{children}</h2>
                    ),
                    h3: ({ children }) => (
                        <h3 className="text-lg font-semibold mt-2 mb-1">{children}</h3>
                    ),
                    em: ({ children }) => (
                        <em>{React.Children.map(children, child => {
                            if (typeof child === 'string') {
                                return renderTextWithCitations(child);
                            }
                            return child;
                        })}</em>
                    ),
                    strong: ({ children }) => (
                        <strong>{React.Children.map(children, child => {
                            if (typeof child === 'string') {
                                return renderTextWithCitations(child);
                            }
                            return child;
                        })}</strong>
                    ),
                    hr: () => <hr className="my-4 border-border" />
                }}
            >
                {processedText}
            </ReactMarkdown>
        </div>
    );
}

// Code Block Component
interface CodeBlockProps {
    content: CodeContent;
}

function CodeBlock({ content }: CodeBlockProps) {
    const [isCopied, setIsCopied] = useState(false);

    const handleCopy = async () => {
        await navigator.clipboard.writeText(content.text);
        setIsCopied(true);
        setTimeout(() => setIsCopied(false), 2000);
    };

    return (
        <div className="relative group">
            <div className="flex items-center justify-between bg-zinc-800 text-zinc-100 px-3 py-1 rounded-t text-xs">
                <span>{content.language || 'code'}</span>
                <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity"
                    onClick={handleCopy}
                >
                    {isCopied ? (
                        <Check className="h-3 w-3 text-green-500" />
                    ) : (
                        <Copy className="h-3 w-3" />
                    )}
                </Button>
            </div>
            <pre className="bg-zinc-900 text-zinc-100 p-3 rounded-b overflow-x-auto text-sm">
                <code>{content.text}</code>
            </pre>
        </div>
    );
}

// Search Results Component
interface SearchResultsProps {
    groups: Array<{ domain: string; entries: Array<{ url: string; title: string; snippet: string }> }>;
}

function SearchResults({ groups }: SearchResultsProps) {
    const [isOpen, setIsOpen] = useState(false);

    const totalResults = groups.reduce((sum, g) => sum + g.entries.length, 0);

    return (
        <Collapsible open={isOpen} onOpenChange={setIsOpen} className="mt-2">
            <CollapsibleTrigger>
                <Button
                    variant="ghost"
                    className="w-full justify-between p-2 h-auto hover:bg-blue-100 dark:hover:bg-blue-900"
                >
                    <span className="flex items-center gap-2 text-blue-600 dark:text-blue-400">
                        <Globe className="h-4 w-4" />
                        <span className="text-sm">
                            {totalResults} web result{totalResults !== 1 ? 's' : ''} from {groups.length} source{groups.length !== 1 ? 's' : ''}
                        </span>
                    </span>
                    {isOpen ? (
                        <ChevronUp className="h-4 w-4" />
                    ) : (
                        <ChevronDown className="h-4 w-4" />
                    )}
                </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
                <div className="mt-2 space-y-2">
                    {groups.map((group, gIdx) => (
                        <div key={gIdx}>
                            <p className="text-xs font-medium text-muted-foreground mb-1">
                                {group.domain}
                            </p>
                            {group.entries.map((entry, eIdx) => (
                                <a
                                    key={eIdx}
                                    href={entry.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="block p-2 rounded hover:bg-muted transition-colors"
                                >
                                    <p className="text-sm font-medium text-blue-600 dark:text-blue-400 flex items-center gap-1">
                                        {entry.title}
                                        <ExternalLink className="h-3 w-3" />
                                    </p>
                                    {entry.snippet && (
                                        <p className="text-xs text-muted-foreground line-clamp-2">
                                            {entry.snippet}
                                        </p>
                                    )}
                                </a>
                            ))}
                        </div>
                    ))}
                </div>
            </CollapsibleContent>
        </Collapsible>
    );
}

// Computer Output Component (Computer Use feature)
interface ComputerOutputBlockProps {
    content: ComputerOutputContent;
}

function ComputerOutputBlock({ content }: ComputerOutputBlockProps) {
    return (
        <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm text-cyan-600 dark:text-cyan-400">
                <Monitor className="h-4 w-4" />
                <span>Computer Use</span>
                {content.state?.os_name && (
                    <Badge variant="outline" className="text-[10px]">
                        {content.state.os_name} {content.state.os_version}
                    </Badge>
                )}
            </div>
            {content.screenshot && (
                <div className="relative rounded-lg overflow-hidden border bg-black">
                    <div className="absolute top-2 left-2 flex items-center gap-2 text-xs text-white/70 bg-black/50 rounded px-2 py-1">
                        <Monitor className="h-3 w-3" />
                        {content.screenshot.width}x{content.screenshot.height}
                    </div>
                    <div className="aspect-video flex items-center justify-center text-muted-foreground">
                        <div className="text-center">
                            <ImageIcon className="h-8 w-8 mx-auto mb-2 opacity-50" />
                            <p className="text-xs">Screenshot</p>
                            <p className="text-[10px] opacity-50">{content.screenshot.asset_pointer}</p>
                        </div>
                    </div>
                </div>
            )}
            {content.state?.installed_software && content.state.installed_software.length > 0 && (
                <div className="text-xs text-muted-foreground">
                    <span className="font-medium">Installed: </span>
                    {content.state.installed_software.join(', ')}
                </div>
            )}
        </div>
    );
}

// User Context Component
interface UserContextBlockProps {
    content: UserEditableContextContent;
}

function UserContextBlock({ content }: UserContextBlockProps) {
    const [isExpanded, setIsExpanded] = useState(false);

    return (
        <Collapsible open={isExpanded} onOpenChange={setIsExpanded}>
            <CollapsibleTrigger>
                <Button
                    variant="ghost"
                    className="w-full justify-between p-2 h-auto hover:bg-amber-100 dark:hover:bg-amber-900"
                >
                    <span className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
                        <UserCircle className="h-4 w-4" />
                        <span className="text-sm">User Context</span>
                    </span>
                    {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
                <div className="mt-2 p-3 bg-amber-50 dark:bg-amber-950/30 rounded-lg border border-amber-200 dark:border-amber-800">
                    <p className="text-sm whitespace-pre-wrap">{content.user_profile}</p>
                </div>
            </CollapsibleContent>
        </Collapsible>
    );
}

// Image Gallery Component (for images in multimodal content)
interface ImageGalleryProps {
    content: TextContent | MultimodalContent;
    imageGenTitle?: string;
}

function ImageGallery({ content, imageGenTitle }: ImageGalleryProps) {
    const getAsset = useAssetStore((state) => state.getAsset);
    const hasAssets = useAssetStore((state) => state.hasAssets);

    const images = useMemo(() => {
        if (!content.parts) return [];
        return content.parts.filter(p =>
            p && typeof p === 'object' &&
            'content_type' in p &&
            (p as { content_type: string }).content_type === 'image_asset_pointer'
        ) as ImageAssetPointerPart[];
    }, [content.parts]);

    if (images.length === 0) return null;

    // Helper to format file size
    const formatSize = (bytes?: number) => {
        if (!bytes) return '';
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    };

    // Check if any image is a DALL-E generated image
    const hasGeneratedImages = images.some(img => img.metadata?.dalle || img.metadata?.generation);

    return (
        <div className="mt-3 space-y-3">
            {/* Title for generated images */}
            {imageGenTitle && hasGeneratedImages && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <ImageIcon className="h-4 w-4 text-muted-foreground" />
                    <span className="font-medium">{imageGenTitle}</span>
                </div>
            )}

            <div className={cn(
                "grid gap-3",
                images.length === 1 ? "grid-cols-1 max-w-md" : "grid-cols-2"
            )}>
                {images.map((img, idx) => {
                    const isGenerated = img.metadata?.dalle || img.metadata?.generation;
                    const generation = img.metadata?.generation;
                    const dalle = img.metadata?.dalle;

                    // Try to get actual image from the asset store
                    const assetInfo = hasAssets && img.asset_pointer ? getAsset(img.asset_pointer) : undefined;
                    const hasActualImage = !!assetInfo;

                    return (
                        <div
                            key={idx}
                            className={cn(
                                "relative rounded-lg overflow-hidden border bg-muted/50",
                                isGenerated
                                    ? "border-muted-foreground/20"
                                    : "border-border"
                            )}
                        >
                            {hasActualImage ? (
                                // Display actual image from zip
                                <a
                                    href={assetInfo.blobUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="block"
                                >
                                    <img
                                        src={assetInfo.blobUrl}
                                        alt={imageGenTitle || `Image ${idx + 1}`}
                                        className="w-full h-auto object-contain max-h-[500px]"
                                    />
                                </a>
                            ) : (
                                // Image placeholder with subtle background
                                <div className={cn(
                                    "flex items-center justify-center",
                                    images.length === 1 ? "aspect-square" : "aspect-square"
                                )}>
                                    <div className="text-center p-4">
                                        {isGenerated ? (
                                            <>
                                                <ImageIcon className="h-10 w-10 mx-auto mb-3 text-muted-foreground/60" />
                                                <p className="text-sm font-medium text-muted-foreground">
                                                    AI Generated Image
                                                </p>
                                                {generation && (
                                                    <p className="text-xs text-muted-foreground/70 mt-1">
                                                        {generation.width}×{generation.height}
                                                        {generation.orientation && ` • ${generation.orientation}`}
                                                    </p>
                                                )}
                                                {img.size_bytes && (
                                                    <p className="text-[10px] text-muted-foreground/60 mt-0.5">
                                                        {formatSize(img.size_bytes)}
                                                    </p>
                                                )}
                                                {dalle?.gen_id && (
                                                    <p className="text-[9px] font-mono text-muted-foreground/50 mt-2 truncate max-w-[200px]" title={dalle.gen_id}>
                                                        ID: {dalle.gen_id.slice(0, 8)}...
                                                    </p>
                                                )}
                                            </>
                                        ) : (
                                            <>
                                                <ImageIcon className="h-10 w-10 mx-auto mb-2 text-muted-foreground/50" />
                                                <p className="text-xs text-muted-foreground">
                                                    Image {idx + 1}
                                                </p>
                                                {img.width && img.height && (
                                                    <p className="text-[10px] text-muted-foreground/60 mt-1">
                                                        {img.width}×{img.height}
                                                    </p>
                                                )}
                                            </>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* Generation badge - more subtle */}
                            {isGenerated && (
                                <div className="absolute top-2 left-2">
                                    <Badge
                                        variant="outline"
                                        className="bg-background/80 text-muted-foreground border-muted-foreground/30 text-[10px] gap-1"
                                    >
                                        DALL·E
                                    </Badge>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            {/* Info notice about exported images - only show if no actual images */}
            {hasGeneratedImages && !hasAssets && (
                <p className="text-[10px] text-muted-foreground/70 italic">
                    Note: Import the full ZIP export to view actual images.
                </p>
            )}
        </div>
    );
}

// Attachments Component
interface AttachmentsProps {
    attachments: Attachment[];
    isUser?: boolean;
}

function Attachments({ attachments, isUser = false }: AttachmentsProps) {
    const getAsset = useAssetStore((state) => state.getAsset);
    const hasAssets = useAssetStore((state) => state.hasAssets);

    if (!attachments || attachments.length === 0) return null;

    // Helper to format file size
    const formatSize = (bytes?: number) => {
        if (!bytes) return '';
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    };

    // Helper to get icon based on mime type
    const getFileIcon = (mimeType?: string, name?: string) => {
        if (mimeType?.startsWith('image/')) return ImageIcon;
        if (mimeType?.includes('json') || name?.endsWith('.json')) return FileJson;
        if (mimeType?.includes('code') || mimeType?.includes('javascript') || mimeType?.includes('python') ||
            name?.endsWith('.py') || name?.endsWith('.js') || name?.endsWith('.ts') || name?.endsWith('.tsx')) return FileCode;
        if (mimeType?.includes('text') || mimeType?.includes('document') ||
            name?.endsWith('.txt') || name?.endsWith('.md') || name?.endsWith('.doc') || name?.endsWith('.docx') ||
            name?.endsWith('.pdf')) return FileText;
        return File;
    };

    // Helper to extract display name from potentially long paths
    const getDisplayName = (name: string) => {
        // Extract just the filename if it's a path
        const parts = name.split('/');
        return parts[parts.length - 1];
    };

    // Colors that work for both user messages (white bg in dark, dark bg in light) and assistant messages
    const containerClasses = isUser
        ? "flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-black/10 dark:bg-white/10 border border-black/10 dark:border-white/20 text-sm"
        : "flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-muted/50 border text-sm";

    const iconClasses = isUser
        ? "h-4 w-4 text-current opacity-60 shrink-0"
        : "h-4 w-4 text-muted-foreground shrink-0";

    const sizeClasses = isUser
        ? "text-[10px] opacity-70"
        : "text-[10px] text-muted-foreground";

    const headerClasses = isUser
        ? "flex items-center gap-1.5 text-xs opacity-70 mb-1.5"
        : "flex items-center gap-1.5 text-xs text-muted-foreground mb-1.5";

    return (
        <div className="mt-2 space-y-1">
            <div className={headerClasses}>
                <Paperclip className="h-3.5 w-3.5" />
                <span>{attachments.length} attachment{attachments.length > 1 ? 's' : ''}</span>
            </div>
            <div className="flex flex-wrap gap-2">
                {attachments.map((attachment, idx) => {
                    const FileIcon = getFileIcon(attachment.mime_type ?? undefined, attachment.name);
                    const displayName = getDisplayName(attachment.name);
                    const sizeStr = formatSize(attachment.size);

                    // Try to get asset from the store using the attachment ID
                    // The attachment.id format is like "file-<hash>"
                    const assetPointer = attachment.id.startsWith('file-service://')
                        ? attachment.id
                        : `file-service://${attachment.id}`;
                    const assetInfo = hasAssets ? getAsset(assetPointer) : undefined;
                    const hasActualFile = !!assetInfo;
                    const isImage = attachment.mime_type?.startsWith('image/') ||
                        attachment.name.match(/\.(png|jpg|jpeg|gif|webp|svg)$/i);

                    // If we have the actual file and it's an image, display it
                    if (hasActualFile && isImage) {
                        return (
                            <a
                                key={attachment.id || idx}
                                href={assetInfo.blobUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="block"
                            >
                                <div className={cn(containerClasses, "p-1")}>
                                    <img
                                        src={assetInfo.blobUrl}
                                        alt={displayName}
                                        className="h-16 w-auto rounded object-cover"
                                    />
                                    <div className="min-w-0">
                                        <p className="truncate font-medium text-xs max-w-[180px]" title={attachment.name}>
                                            {displayName}
                                        </p>
                                        {sizeStr && (
                                            <p className={sizeClasses}>{sizeStr}</p>
                                        )}
                                    </div>
                                </div>
                            </a>
                        );
                    }

                    // If we have the actual file, make it downloadable
                    if (hasActualFile) {
                        return (
                            <a
                                key={attachment.id || idx}
                                href={assetInfo.blobUrl}
                                download={displayName}
                                className={cn(containerClasses, "hover:bg-muted cursor-pointer")}
                            >
                                <FileIcon className={iconClasses} />
                                <div className="min-w-0">
                                    <p className="truncate font-medium text-xs max-w-[180px]" title={attachment.name}>
                                        {displayName}
                                    </p>
                                    {sizeStr && (
                                        <p className={sizeClasses}>{sizeStr}</p>
                                    )}
                                </div>
                                <Download className={cn(iconClasses, "h-3 w-3 ml-1")} />
                            </a>
                        );
                    }

                    return (
                        <div
                            key={attachment.id || idx}
                            className={containerClasses}
                        >
                            <FileIcon className={iconClasses} />
                            <div className="min-w-0">
                                <p className="truncate font-medium text-xs max-w-[180px]" title={attachment.name}>
                                    {displayName}
                                </p>
                                {sizeStr && (
                                    <p className={sizeClasses}>{sizeStr}</p>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

// Helper functions
function extractTextContent(message: Message): string {
    const content = message.content;

    switch (content.content_type) {
        case 'text':
        case 'multimodal_text':
            return (content as TextContent).parts?.map(p => {
                if (typeof p === 'string') return p;
                if (p && typeof p === 'object' && 'content_type' in p && p.content_type === 'audio_transcription' && 'text' in p) {
                    return (p as { text: string }).text;
                }
                return '';
            }).filter(t => t.length > 0).join('\n') || '';
        case 'code':
            return (content as CodeContent).text;
        case 'thoughts':
            return (content as ThoughtsContent).thoughts?.map(t => t.content).join('\n') || '';
        case 'reasoning_recap':
            return (content as { recap: string }).recap;
        case 'execution_output':
            return (content as { text: string }).text;
        default:
            return '';
    }
}

function formatDuration(seconds: number): string {
    if (seconds < 60) {
        return `${Math.round(seconds)}s`;
    } else if (seconds < 3600) {
        const minutes = Math.floor(seconds / 60);
        const secs = Math.round(seconds % 60);
        return secs > 0 ? `${minutes}m ${secs}s` : `${minutes}m`;
    } else {
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.round((seconds % 3600) / 60);
        return `${hours}h ${minutes}m`;
    }
}
