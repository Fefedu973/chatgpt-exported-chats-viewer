// Main App Layout Component

import { useCallback, useEffect, useState } from 'react';
import {
    MessageSquare,
    BarChart3,
    Search,
    Settings,
    Home,
    GitBranch,
    MessageCircle,
    Menu,
    Moon,
    Sun,
    Trash2,
    Database,
    FileJson,
    Loader2
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger
} from '@/components/ui/dialog';
import {
    ResizableHandle,
    ResizablePanel,
    ResizablePanelGroup
} from '@/components/ui/resizable';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
    SidebarProvider,
    SidebarInset
} from '@/components/ui/sidebar';
import { useAppStore } from '@/lib/store';
import { hasData as checkHasData, getFullConversation, clearDatabase, getDatabaseStats } from '@/lib/database';
import { buildConversationTree } from '@/lib/treeBuilder';
import { FileImport } from './FileImport';
import { ConversationList } from './ConversationList';
import { MessageViewer } from './MessageViewer';
import { ConversationTreeView } from './ConversationTree';
import { AnalyticsDashboard } from './AnalyticsDashboard';
import { GlobalSearch } from './GlobalSearch';
import { AppSidebar } from './AppSidebar';
import { RawDataViewer } from './RawDataViewer';

export function AppLayout() {
    const {
        currentView,
        setCurrentView,
        conversationView,
        setConversationView,
        hasData,
        setHasData,
        selectedConversationId,
        setSelectedConversation,
        showSystemMessages,
        setShowSystemMessages,
        expandAllThinking,
        setExpandAllThinking,
        collapseAgenticMessages,
        setCollapseAgenticMessages
    } = useAppStore();

    const [searchOpen, setSearchOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [clearDialogOpen, setClearDialogOpen] = useState(false);
    const [isClearing, setIsClearing] = useState(false);
    const [dbStats, setDbStats] = useState<{ conversationCount: number; messageCount: number; lastImportDate: number | null } | null>(null);
    const [isDark, setIsDark] = useState(false);

    // Check for existing data on mount
    useEffect(() => {
        const checkData = async () => {
            const exists = await checkHasData();
            setHasData(exists);
            if (exists) {
                const stats = await getDatabaseStats();
                setDbStats(stats);
            }
        };
        checkData();
    }, [setHasData]);

    // Keyboard shortcuts
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            // Cmd/Ctrl + K for search
            if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
                e.preventDefault();
                setSearchOpen(true);
            }
            // Escape to close search
            if (e.key === 'Escape' && searchOpen) {
                setSearchOpen(false);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [searchOpen]);

    // Handle conversation selection
    const handleSelectConversation = useCallback(async (id: string) => {
        try {
            const conversation = await getFullConversation(id);
            if (conversation) {
                const tree = buildConversationTree(conversation);
                setSelectedConversation(id, conversation, tree);
                setCurrentView('conversations');
            }
        } catch (error) {
            console.error('Failed to load conversation:', error);
        }
    }, [setSelectedConversation, setCurrentView]);

    // Handle import complete
    const handleImportComplete = useCallback(() => {
        setHasData(true);
        setCurrentView('conversations');
        getDatabaseStats().then(setDbStats);
    }, [setHasData, setCurrentView]);

    // Handle clear data
    const handleClearData = useCallback(async () => {
        setIsClearing(true);
        try {
            await clearDatabase();
            setHasData(false);
            setSelectedConversation(null, null, null);
            setDbStats(null);
            setClearDialogOpen(false);
            setSettingsOpen(false); // Close both dialogs on success
            setCurrentView('home');
        } finally {
            setIsClearing(false);
        }
    }, [setHasData, setSelectedConversation, setCurrentView]);

    // Toggle dark mode
    const toggleDarkMode = useCallback(() => {
        const newIsDark = !isDark;
        setIsDark(newIsDark);
        document.documentElement.classList.toggle('dark', newIsDark);
    }, [isDark]);

    // Initialize dark mode from system preference
    useEffect(() => {
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        setIsDark(prefersDark);
        document.documentElement.classList.toggle('dark', prefersDark);
    }, []);

    return (
        <TooltipProvider>
            <div className="h-screen flex flex-col bg-background">
                {/* Top Navigation Bar - sticky above everything */}
                <header className="h-14 border-b flex items-center justify-between px-4 shrink-0 bg-background z-50">
                    <div className="flex items-center gap-4">
                        <div className="flex items-center gap-2">
                            <MessageSquare className="h-6 w-6 text-primary" />
                            <span className="font-semibold text-lg">ChatGPT Viewer</span>
                        </div>

                        {hasData && dbStats && (
                            <Badge variant="secondary" className="hidden md:flex items-center gap-1">
                                <Database className="h-3 w-3" />
                                {dbStats.conversationCount.toLocaleString()} chats
                            </Badge>
                        )}
                    </div>

                    <div className="flex items-center gap-2">
                        {/* Search Button - Desktop */}
                        {hasData && (
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setSearchOpen(true)}
                                className="hidden sm:flex items-center gap-2 text-muted-foreground"
                            >
                                <Search className="h-4 w-4" />
                                <span>Search...</span>
                                <kbd className="hidden md:inline-flex h-5 items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground">
                                    <span className="text-xs">⌘</span>K
                                </kbd>
                            </Button>
                        )}

                        {/* Search Button - Mobile */}
                        {hasData && (
                            <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setSearchOpen(true)}
                                className="sm:hidden"
                            >
                                <Search className="h-5 w-5" />
                            </Button>
                        )}

                        {/* Mobile menu */}
                        <Sheet>
                            <SheetTrigger>
                                <Button variant="ghost" size="icon" className="md:hidden">
                                    <Menu className="h-5 w-5" />
                                </Button>
                            </SheetTrigger>
                            <SheetContent side="right" className="px-4">
                                <SheetHeader>
                                    <SheetTitle>Menu</SheetTitle>
                                </SheetHeader>
                                <div className="py-4 flex flex-col gap-2">
                                    <NavButton
                                        icon={Home}
                                        label="Home"
                                        active={currentView === 'home'}
                                        onClick={() => setCurrentView('home')}
                                    />
                                    <NavButton
                                        icon={MessageSquare}
                                        label="Conversations"
                                        active={currentView === 'conversations'}
                                        onClick={() => setCurrentView('conversations')}
                                        disabled={!hasData}
                                    />
                                    <NavButton
                                        icon={BarChart3}
                                        label="Analytics"
                                        active={currentView === 'analytics'}
                                        onClick={() => setCurrentView('analytics')}
                                        disabled={!hasData}
                                    />
                                    <div className="border-t my-2" />
                                    <NavButton
                                        icon={Search}
                                        label="Search"
                                        active={searchOpen}
                                        onClick={() => setSearchOpen(true)}
                                        disabled={!hasData}
                                    />
                                </div>
                            </SheetContent>
                        </Sheet>

                        {/* Dark mode toggle */}
                        <Tooltip>
                            <TooltipTrigger>
                                <Button variant="ghost" size="icon" onClick={toggleDarkMode}>
                                    {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent>Toggle dark mode</TooltipContent>
                        </Tooltip>

                        {/* Settings */}
                        <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
                            <DialogTrigger>
                                <Button variant="ghost" size="icon">
                                    <Settings className="h-4 w-4" />
                                </Button>
                            </DialogTrigger>
                            <DialogContent>
                                <DialogHeader>
                                    <DialogTitle>Settings</DialogTitle>
                                </DialogHeader>
                                <div className="space-y-6 py-4">
                                    <div className="flex items-center justify-between">
                                        <Label htmlFor="show-system">Show system messages</Label>
                                        <Switch
                                            id="show-system"
                                            checked={showSystemMessages}
                                            onCheckedChange={setShowSystemMessages}
                                        />
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <Label htmlFor="expand-thinking">Expand all thinking</Label>
                                        <Switch
                                            id="expand-thinking"
                                            checked={expandAllThinking}
                                            onCheckedChange={setExpandAllThinking}
                                        />
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <div className="space-y-0.5">
                                            <Label htmlFor="collapse-agentic">Collapse agentic messages</Label>
                                            <p className="text-xs text-muted-foreground">
                                                Groups thinking, tool calls, and code execution into collapsible sections
                                            </p>
                                        </div>
                                        <Switch
                                            id="collapse-agentic"
                                            checked={collapseAgenticMessages}
                                            onCheckedChange={setCollapseAgenticMessages}
                                        />
                                    </div>
                                    <Separator />
                                    <div className="space-y-2">
                                        <h4 className="text-sm font-medium">Data Management</h4>
                                        {dbStats && (
                                            <div className="text-sm text-muted-foreground">
                                                <p>{dbStats.conversationCount.toLocaleString()} conversations</p>
                                                <p>{dbStats.messageCount.toLocaleString()} messages</p>
                                                {dbStats.lastImportDate && (
                                                    <p>Last import: {new Date(dbStats.lastImportDate).toLocaleDateString()}</p>
                                                )}
                                            </div>
                                        )}
                                        <Dialog open={clearDialogOpen} onOpenChange={setClearDialogOpen}>
                                            <DialogTrigger>
                                                <Button variant="destructive" size="sm" className="w-full">
                                                    <Trash2 className="h-4 w-4 mr-2" />
                                                    Clear All Data
                                                </Button>
                                            </DialogTrigger>
                                            <DialogContent>
                                                <DialogHeader>
                                                    <DialogTitle>Clear All Data</DialogTitle>
                                                    <DialogDescription>
                                                        This will permanently delete all imported conversations from your browser.
                                                        This action cannot be undone.
                                                    </DialogDescription>
                                                </DialogHeader>
                                                <DialogFooter>
                                                    <Button variant="outline" onClick={() => setClearDialogOpen(false)} disabled={isClearing}>
                                                        Cancel
                                                    </Button>
                                                    <Button variant="destructive" onClick={handleClearData} disabled={isClearing}>
                                                        {isClearing ? (
                                                            <>
                                                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                                                Clearing...
                                                            </>
                                                        ) : (
                                                            'Clear Data'
                                                        )}
                                                    </Button>
                                                </DialogFooter>
                                            </DialogContent>
                                        </Dialog>
                                    </div>
                                </div>
                            </DialogContent>
                        </Dialog>
                    </div>
                </header>

                {/* Sidebar + Main Content Area */}
                <div className="flex-1 flex overflow-hidden">
                    <SidebarProvider defaultOpen={true} className="flex-1 min-h-0 h-full [&_[data-slot=sidebar-container]]:relative [&_[data-slot=sidebar-container]]:inset-y-auto [&_[data-slot=sidebar-container]]:h-full">
                        <AppSidebar dbStats={dbStats} />
                        <SidebarInset className="flex-1 overflow-hidden">
                            {/* Main Content Area */}
                            <main className="h-full overflow-hidden">
                                {currentView === 'home' && (
                                    <div className="h-full flex items-center justify-center p-4">
                                        <div className="max-w-2xl w-full space-y-8">
                                            <div className="text-center space-y-2">
                                                <h1 className="text-4xl font-bold">ChatGPT Viewer</h1>
                                                <p className="text-xl text-muted-foreground">
                                                    Explore and analyze your ChatGPT conversation history
                                                </p>
                                            </div>

                                            <FileImport onComplete={handleImportComplete} />

                                            <div className="grid grid-cols-3 gap-4 text-center">
                                                <FeatureCard
                                                    icon={MessageSquare}
                                                    title="Browse Chats"
                                                    description="Navigate through your conversations with branch support"
                                                />
                                                <FeatureCard
                                                    icon={GitBranch}
                                                    title="Tree View"
                                                    description="Visualize conversation branches like git history"
                                                />
                                                <FeatureCard
                                                    icon={BarChart3}
                                                    title="Analytics"
                                                    description="Deep insights into your usage patterns"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {currentView === 'conversations' && hasData && (
                                    <>
                                        {/* Mobile Layout */}
                                        <div className="md:hidden h-full">
                                            {!selectedConversationId ? (
                                                <ConversationList onSelectConversation={handleSelectConversation} />
                                            ) : (
                                                <div className="h-full flex flex-col">
                                                    {/* Mobile Header with Back Button */}
                                                    <div className="flex items-center gap-2 p-2 border-b shrink-0">
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            onClick={() => setSelectedConversation(null, null, null)}
                                                        >
                                                            ← Back
                                                        </Button>
                                                        <div className="flex-1" />
                                                        <Button
                                                            variant={conversationView === 'chat' ? 'secondary' : 'ghost'}
                                                            size="sm"
                                                            onClick={() => setConversationView('chat')}
                                                        >
                                                            <MessageCircle className="h-4 w-4" />
                                                        </Button>
                                                        <Button
                                                            variant={conversationView === 'tree' ? 'secondary' : 'ghost'}
                                                            size="sm"
                                                            onClick={() => setConversationView('tree')}
                                                        >
                                                            <GitBranch className="h-4 w-4" />
                                                        </Button>
                                                        <Button
                                                            variant={conversationView === 'data' ? 'secondary' : 'ghost'}
                                                            size="sm"
                                                            onClick={() => setConversationView('data')}
                                                        >
                                                            <FileJson className="h-4 w-4" />
                                                        </Button>
                                                    </div>

                                                    {/* Content */}
                                                    <div className="flex-1 min-h-0 overflow-hidden">
                                                        {conversationView === 'chat' && (
                                                            <MessageViewer className="h-full" />
                                                        )}
                                                        {conversationView === 'tree' && (
                                                            <ConversationTreeView />
                                                        )}
                                                        {conversationView === 'data' && (
                                                            <RawDataViewer className="h-full" />
                                                        )}
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* Desktop Layout */}
                                        <div className="hidden md:block h-full">
                                            <ResizablePanelGroup orientation="horizontal" className="h-full">
                                                <ResizablePanel defaultSize={315} minSize={315} maxSize={500} className="min-w-[250px]">
                                                    <ConversationList onSelectConversation={handleSelectConversation} />
                                                </ResizablePanel>

                                                <ResizableHandle withHandle />

                                                <ResizablePanel minSize={400} className="min-w-[400px]">
                                                    <div className="h-full flex flex-col">
                                                        {/* View Toggle */}
                                                        {selectedConversationId && (
                                                            <div className="flex items-center gap-2 p-2 border-b">
                                                                <Button
                                                                    variant={conversationView === 'chat' ? 'secondary' : 'ghost'}
                                                                    size="sm"
                                                                    onClick={() => setConversationView('chat')}
                                                                >
                                                                    <MessageCircle className="h-4 w-4 mr-1" />
                                                                    Chat
                                                                </Button>
                                                                <Button
                                                                    variant={conversationView === 'tree' ? 'secondary' : 'ghost'}
                                                                    size="sm"
                                                                    onClick={() => setConversationView('tree')}
                                                                >
                                                                    <GitBranch className="h-4 w-4 mr-1" />
                                                                    Tree
                                                                </Button>
                                                                <Button
                                                                    variant={conversationView === 'data' ? 'secondary' : 'ghost'}
                                                                    size="sm"
                                                                    onClick={() => setConversationView('data')}
                                                                >
                                                                    <FileJson className="h-4 w-4 mr-1" />
                                                                    Data
                                                                </Button>
                                                            </div>
                                                        )}

                                                        {/* Content */}
                                                        <div className="flex-1 min-h-0 overflow-hidden">
                                                            {conversationView === 'chat' && (
                                                                <MessageViewer className="h-full" />
                                                            )}
                                                            {conversationView === 'tree' && (
                                                                <ConversationTreeView />
                                                            )}
                                                            {conversationView === 'data' && (
                                                                <RawDataViewer className="h-full" />
                                                            )}
                                                        </div>
                                                    </div>
                                                </ResizablePanel>
                                            </ResizablePanelGroup>
                                        </div>
                                    </>
                                )}

                                {currentView === 'analytics' && hasData && (
                                    <AnalyticsDashboard />
                                )}
                            </main>
                        </SidebarInset>
                    </SidebarProvider>
                </div>

                {/* Global Search */}
                <GlobalSearch
                    open={searchOpen}
                    onOpenChange={setSearchOpen}
                    onSelectConversation={handleSelectConversation}
                />
            </div>
        </TooltipProvider>
    );
}

// Nav Button Component (for mobile)
interface NavButtonProps {
    icon: React.ElementType;
    label: string;
    active: boolean;
    onClick: () => void;
    disabled?: boolean;
    fullWidth?: boolean;
}

function NavButton({ icon: Icon, label, active, onClick, disabled, fullWidth = true }: NavButtonProps) {
    return (
        <Button
            variant={active ? 'secondary' : 'ghost'}
            className={fullWidth ? 'w-full justify-start' : 'justify-start'}
            onClick={onClick}
            disabled={disabled}
        >
            <Icon className="h-4 w-4 mr-2" />
            {label}
        </Button>
    );
}

// Feature Card Component
interface FeatureCardProps {
    icon: React.ElementType;
    title: string;
    description: string;
}

function FeatureCard({ icon: Icon, title, description }: FeatureCardProps) {
    return (
        <div className="p-4 rounded-lg border bg-card">
            <Icon className="h-8 w-8 mx-auto mb-2 text-primary" />
            <h3 className="font-medium">{title}</h3>
            <p className="text-sm text-muted-foreground">{description}</p>
        </div>
    );
}
