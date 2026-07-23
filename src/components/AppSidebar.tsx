// App Sidebar Component using shadcn/ui Sidebar

import {
    Home,
    MessageSquare,
    BarChart3,
    PanelLeftClose,
    PanelLeft
} from 'lucide-react';
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupContent,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarRail,
    useSidebar
} from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/lib/store';

interface AppSidebarProps {
    dbStats: { conversationCount: number; messageCount: number; lastImportDate: number | null } | null;
}

export function AppSidebar({ dbStats }: AppSidebarProps) {
    const {
        currentView,
        setCurrentView,
        hasData
    } = useAppStore();

    const { toggleSidebar, state } = useSidebar();

    const menuItems = [
        {
            title: 'Home',
            icon: Home,
            view: 'home' as const,
            disabled: false
        },
        {
            title: 'Conversations',
            icon: MessageSquare,
            view: 'conversations' as const,
            disabled: !hasData
        },
        {
            title: 'Analytics',
            icon: BarChart3,
            view: 'analytics' as const,
            disabled: !hasData
        }
    ];

    return (
        <Sidebar collapsible="icon">
            <SidebarContent className="pt-2">
                <SidebarGroup>
                    <SidebarGroupContent>
                        <SidebarMenu>
                            {menuItems.map((item) => (
                                <SidebarMenuItem key={item.title}>
                                    <SidebarMenuButton
                                        onClick={() => !item.disabled && setCurrentView(item.view)}
                                        isActive={currentView === item.view}
                                        tooltip={item.title}
                                        disabled={item.disabled}
                                        className={item.disabled ? 'opacity-50 cursor-not-allowed' : ''}
                                    >
                                        <item.icon />
                                        <span>{item.title}</span>
                                    </SidebarMenuButton>
                                </SidebarMenuItem>
                            ))}
                        </SidebarMenu>
                    </SidebarGroupContent>
                </SidebarGroup>
            </SidebarContent>

            <SidebarFooter className="border-t p-2">
                {state === 'expanded' && dbStats && (
                    <div className="px-2 pb-2 text-xs text-muted-foreground">
                        {dbStats.conversationCount.toLocaleString()} conversations ·{' '}
                        {dbStats.messageCount.toLocaleString()} messages
                    </div>
                )}
                <Button
                    variant="ghost"
                    size="sm"
                    className="w-full justify-center"
                    onClick={toggleSidebar}
                >
                    {state === 'expanded' ? (
                        <PanelLeftClose className="h-4 w-4" />
                    ) : (
                        <PanelLeft className="h-4 w-4" />
                    )}
                </Button>
            </SidebarFooter>

            <SidebarRail />
        </Sidebar>
    );
}
