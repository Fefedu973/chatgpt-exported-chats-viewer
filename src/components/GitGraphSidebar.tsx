// Git Graph-like Sidebar for Chat Navigation
// Renders a VSCode Git Graph style visualization with parallel branch columns

import { useMemo, useCallback, useRef, useEffect, type CSSProperties } from 'react';
import { User, Bot, Settings, Wrench, Mic, GitBranch, PanelRightClose, PanelRight, PlayCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAppStore } from '@/lib/store';
import { type ConversationTree, flattenTreeForVisualization } from '@/lib/treeBuilder';
import type { Message } from '@/types/chatgpt';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';

// Colors for different branches - matching VSCode Git Graph extension
const BRANCH_COLORS = [
    { stroke: '#4285f4', fill: '#4285f4' }, // blue
    { stroke: '#34a853', fill: '#34a853' }, // green
    { stroke: '#fbbc05', fill: '#fbbc05' }, // yellow
    { stroke: '#ea4335', fill: '#ea4335' }, // red
    { stroke: '#9c27b0', fill: '#9c27b0' }, // purple
    { stroke: '#00bcd4', fill: '#00bcd4' }, // cyan
    { stroke: '#ff9800', fill: '#ff9800' }, // orange
    { stroke: '#e91e63', fill: '#e91e63' }, // pink
];

// Graph layout constants
const ROW_HEIGHT = 28;
const COLUMN_WIDTH = 16;
const DOT_RADIUS = 4;
const DOT_RADIUS_BRANCH = 5;
const LINE_WIDTH = 2;
const GRAPH_PADDING = 12;

interface GraphRow {
    id: string;
    message: Message | null;
    column: number;
    branchColorIndex: number;
    isCurrentPath: boolean;
    isBranchPoint: boolean;
    isMergePoint: boolean;
    parentId: string | null;
    parentColumn: number | null;
    depth: number;
    isAgentic: boolean;
    childColumns: number[]; // columns that continue from this node
}

interface GitGraphSidebarProps {
    tree: ConversationTree;
    currentPath: string[];
    onNodeSelect: (nodeId: string) => void;
    onScrollToMessage: (nodeId: string) => void;
    isOpen: boolean;
    onToggle: () => void;
    className?: string;
}

// Helper to get message preview text
function getPreviewText(message: Message | null): string {
    if (!message) return '';

    const content = message.content;
    if (content.content_type === 'text' || content.content_type === 'multimodal_text') {
        const parts = (content as { parts?: unknown[] }).parts || [];
        const text = parts.map(p => {
            if (typeof p === 'string') return p;
            if (p && typeof p === 'object' && 'content_type' in p &&
                (p as { content_type: string }).content_type === 'audio_transcription' &&
                'text' in p) {
                return (p as { text: string }).text;
            }
            return '';
        }).filter(t => t.length > 0).join(' ');
        return text.slice(0, 60) + (text.length > 60 ? '...' : '');
    } else if (content.content_type === 'code') {
        return '[Code]';
    } else if (content.content_type === 'thoughts') {
        return '[Thinking...]';
    } else if (content.content_type === 'execution_output') {
        return '[Output]';
    } else if (content.content_type === 'tether_browsing_display') {
        return '[Web browsing]';
    } else if (content.content_type === 'computer_output') {
        return '[Computer action]';
    }
    return '';
}

// Helper to check if message is voice
function isVoiceMessage(message: Message | null): boolean {
    if (!message) return false;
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
}

function RoleIcon({
    role,
    isSyntheticRoot = false,
    className,
    style
}: {
    role: string;
    isSyntheticRoot?: boolean;
    className?: string;
    style?: CSSProperties;
}) {
    const props = { className, style };
    if (isSyntheticRoot) return <PlayCircle {...props} />;
    switch (role) {
        case 'user': return <User {...props} />;
        case 'assistant': return <Bot {...props} />;
        case 'system': return <Settings {...props} />;
        case 'tool': return <Wrench {...props} />;
        default: return <User {...props} />;
    }
}

// Type for secondary carry lines
type SecondaryLine = { column: number; branchColorIndex: number };

export function GitGraphSidebar({
    tree,
    currentPath,
    onNodeSelect,
    onScrollToMessage,
    isOpen,
    onToggle,
    className
}: GitGraphSidebarProps) {
    const scrollAreaRef = useRef<HTMLDivElement>(null);
    const { collapseAgenticMessages } = useAppStore();

    // Build graph data - use flattened tree for proper filtering
    const { graphRows, maxColumn, secondaryLinesByRow } = useMemo(() => {
        // Get filtered nodes from the visualization flattener with current path
        const { nodes: flatNodes, edges } = flattenTreeForVisualization(tree, collapseAgenticMessages, currentPath);

        // Build maps for O(1) lookups
        const flatNodeById = new Map(flatNodes.map(n => [n.id, n]));
        const parentMap = new Map<string, string>();
        const childrenMap = new Map<string, string[]>();

        for (const edge of edges) {
            parentMap.set(edge.target, edge.source);
            const arr = childrenMap.get(edge.source);
            if (arr) arr.push(edge.target);
            else childrenMap.set(edge.source, [edge.target]);
        }

        // Build column assignments
        const nodeColumnMap = new Map<string, number>();
        const nodeColorMap = new Map<string, number>();
        let maxCol = 0;
        let nextColorIndex = 0;

        // Sort nodes by depth and then by x position for consistent ordering
        const sortedNodes = [...flatNodes].sort((a, b) => {
            if (a.depth !== b.depth) return a.depth - b.depth;
            return a.x - b.x;
        });

        // Assign columns based on x position (already calculated by the flattener)
        const xToColumn = new Map<number, number>();
        let columnIdx = 0;

        const uniqueXs = [...new Set(sortedNodes.map(n => n.x))].sort((a, b) => a - b);
        for (const x of uniqueXs) {
            xToColumn.set(x, columnIdx++);
        }

        maxCol = Math.max(0, columnIdx - 1);

        // Assign colors based on branches
        for (const node of sortedNodes) {
            const column = xToColumn.get(node.x) ?? 0;
            nodeColumnMap.set(node.id, column);

            // Get parent's color or assign new one
            const parentId = parentMap.get(node.id);
            if (parentId && nodeColorMap.has(parentId)) {
                const parentCol = nodeColumnMap.get(parentId);
                if (parentCol === column) {
                    // Same column, inherit color
                    nodeColorMap.set(node.id, nodeColorMap.get(parentId)!);
                } else {
                    // Different column, new color
                    nodeColorMap.set(node.id, nextColorIndex++ % BRANCH_COLORS.length);
                }
            } else {
                nodeColorMap.set(node.id, nextColorIndex++ % BRANCH_COLORS.length);
            }
        }

        // Build rows in display order (DFS)
        const rows: GraphRow[] = [];

        function buildRows(nodeId: string): void {
            const flatNode = flatNodeById.get(nodeId);
            if (!flatNode) return;

            const column = nodeColumnMap.get(nodeId) ?? 0;
            const colorIndex = nodeColorMap.get(nodeId) ?? 0;
            const parentId = parentMap.get(nodeId);
            const parentColumn = parentId ? nodeColumnMap.get(parentId) ?? null : null;

            // Find children
            const children = childrenMap.get(nodeId) ?? [];
            const childColumns = children.map(cId => nodeColumnMap.get(cId) ?? 0);

            rows.push({
                id: nodeId,
                message: flatNode.message,
                column,
                branchColorIndex: colorIndex,
                isCurrentPath: flatNode.isCurrentPath,
                isBranchPoint: flatNode.isBranchPoint,
                isMergePoint: false,
                parentId: parentId ?? null,
                parentColumn,
                depth: flatNode.depth,
                isAgentic: false, // Already filtered out by flattenTreeForVisualization
                childColumns
            });

            // Process children
            for (const childId of children) {
                buildRows(childId);
            }
        }

        // Find root(s) - nodes without parents
        const nodesWithParents = new Set(edges.map(e => e.target));
        const roots = flatNodes.filter(n => !nodesWithParents.has(n.id));

        for (const root of roots) {
            buildRows(root.id);
        }

        // --- Secondary vertical lines (carry lines) ---
        // For each edge parent->child, if there are rows in between (gap in DFS order),
        // draw a vertical line in the child's column for those intermediate rows.
        const indexById = new Map<string, number>();
        rows.forEach((r, i) => indexById.set(r.id, i));

        const startEvents: SecondaryLine[][] = Array.from({ length: rows.length }, () => []);
        const endEvents: SecondaryLine[][] = Array.from({ length: rows.length }, () => []);

        for (const e of edges) {
            const p = indexById.get(e.source);
            const c = indexById.get(e.target);
            if (p == null || c == null) continue;

            // Need at least one row gap
            if (c <= p + 1) continue;

            const col = nodeColumnMap.get(e.target) ?? 0;
            const colorIdx = nodeColorMap.get(e.target) ?? 0;

            // Active on rows (p+1) .. (c-1)
            startEvents[p + 1].push({ column: col, branchColorIndex: colorIdx });
            endEvents[c].push({ column: col, branchColorIndex: colorIdx }); // end BEFORE child row
        }

        // Sweep to build per-row lists
        const active = new Map<number, Map<number, number>>(); // col -> (colorIdx -> count)
        const secondaryByRow: SecondaryLine[][] = Array.from({ length: rows.length }, () => []);

        const add = (col: number, colorIdx: number) => {
            let colors = active.get(col);
            if (!colors) {
                colors = new Map();
                active.set(col, colors);
            }
            colors.set(colorIdx, (colors.get(colorIdx) ?? 0) + 1);
        };

        const remove = (col: number, colorIdx: number) => {
            const colors = active.get(col);
            if (!colors) return;
            const next = (colors.get(colorIdx) ?? 0) - 1;
            if (next <= 0) colors.delete(colorIdx);
            else colors.set(colorIdx, next);
            if (colors.size === 0) active.delete(col);
        };

        const pickColor = (colors: Map<number, number>) => {
            // choose the most frequent color for robustness
            let bestColor = 0;
            let bestCount = -1;
            for (const [ci, count] of colors) {
                if (count > bestCount) {
                    bestCount = count;
                    bestColor = ci;
                }
            }
            return bestColor;
        };

        for (let i = 0; i < rows.length; i++) {
            // remove intervals that end at this row
            for (const ev of endEvents[i]) remove(ev.column, ev.branchColorIndex);
            // add intervals that start at this row
            for (const ev of startEvents[i]) add(ev.column, ev.branchColorIndex);

            const row = rows[i];

            // Build list for this row (exclude the row's own column to avoid color clashes)
            const lines: SecondaryLine[] = [];
            for (const [col, colors] of active) {
                if (col === row.column) continue;
                lines.push({ column: col, branchColorIndex: pickColor(colors) });
            }
            secondaryByRow[i] = lines;
        }

        return { graphRows: rows, maxColumn: maxCol, secondaryLinesByRow: secondaryByRow };
    }, [tree, collapseAgenticMessages, currentPath]);

    // Since flattenTreeForVisualization already filters based on collapse mode,
    // visibleRows is just graphRows directly
    const visibleRows = graphRows;

    // Handle click - smart navigation
    // If in current path: scroll to it
    // If not in current path: navigate to that branch AND scroll to it
    const handleRowClick = useCallback((nodeId: string, isInCurrentPath: boolean) => {
        if (isInCurrentPath) {
            // Just scroll to the message
            onScrollToMessage(nodeId);
        } else {
            // Navigate to this branch (change path) and scroll
            onNodeSelect(nodeId);
            onScrollToMessage(nodeId);
        }
    }, [onScrollToMessage, onNodeSelect]);

    // Scroll current path node into view
    useEffect(() => {
        if (!isOpen) return;

        const currentNodeId = currentPath[currentPath.length - 1];
        if (!currentNodeId) return;

        // Find the element and scroll to it
        setTimeout(() => {
            const element = document.getElementById(`graph-node-${currentNodeId}`);
            if (element) {
                element.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }, 100);
    }, [currentPath, isOpen]);

    const graphWidth = (maxColumn + 1) * COLUMN_WIDTH + GRAPH_PADDING * 2;

    if (!isOpen) {
        return (
            <div className={cn('flex flex-col border-l bg-background', className)}>
                <Button
                    variant="ghost"
                    size="icon"
                    className="m-2"
                    onClick={onToggle}
                    title="Open Git Graph"
                >
                    <PanelRight className="h-4 w-4" />
                </Button>
            </div>
        );
    }

    // Render SVG lines for a row
    function renderGraphLines(
        row: GraphRow,
        rowIndex: number,
        allRows: GraphRow[]
    ): React.ReactNode {
        const elements: React.ReactNode[] = [];
        const centerY = ROW_HEIGHT / 2;
        const x = GRAPH_PADDING + row.column * COLUMN_WIDTH;
        const color = BRANCH_COLORS[row.branchColorIndex];

        // Draw secondary carry lines (behind everything else)
        // These show branches that exist but are rendered in different DFS sections
        const secondary = secondaryLinesByRow[rowIndex] ?? [];
        for (const s of secondary) {
            const sx = GRAPH_PADDING + s.column * COLUMN_WIDTH;
            const sc = BRANCH_COLORS[s.branchColorIndex];
            elements.push(
                <line
                    key={`secondary-${row.id}-${s.column}`}
                    x1={sx}
                    y1={0}
                    x2={sx}
                    y2={ROW_HEIGHT}
                    stroke={sc.stroke}
                    strokeWidth={LINE_WIDTH}
                    opacity={0.55}
                />
            );
        }

        // Draw line from parent
        if (row.parentColumn !== null) {
            if (row.parentColumn === row.column) {
                // Straight line from above (same column as parent)
                elements.push(
                    <line
                        key={`line-from-parent-${row.id}`}
                        x1={x}
                        y1={0}
                        x2={x}
                        y2={centerY}
                        stroke={color.stroke}
                        strokeWidth={LINE_WIDTH}
                    />
                );
            } else {
                // This is the first node of a new branch (different column than parent)
                // The curve was drawn by the parent row - we just need a line from top to center
                elements.push(
                    <line
                        key={`line-from-curve-${row.id}`}
                        x1={x}
                        y1={0}
                        x2={x}
                        y2={centerY}
                        stroke={color.stroke}
                        strokeWidth={LINE_WIDTH}
                    />
                );
            }
        }

        // Draw lines to children (going down)
        if (row.childColumns.length > 0) {
            // Get the actual children rows to determine their colors
            const childRows = allRows.filter(r => r.parentId === row.id);

            for (const childCol of row.childColumns) {
                // Find the child row in this column
                const childRow = childRows.find(cr => cr.column === childCol);
                const childColor = childRow
                    ? BRANCH_COLORS[childRow.branchColorIndex]
                    : (childCol === row.column ? color : BRANCH_COLORS[(row.branchColorIndex + 1) % BRANCH_COLORS.length]);
                const childX = GRAPH_PADDING + childCol * COLUMN_WIDTH;

                if (childCol === row.column) {
                    // Straight line down to same column
                    elements.push(
                        <line
                            key={`line-to-child-${row.id}-${childCol}`}
                            x1={x}
                            y1={centerY}
                            x2={x}
                            y2={ROW_HEIGHT}
                            stroke={childColor.stroke}
                            strokeWidth={LINE_WIDTH}
                        />
                    );
                } else {
                    // Branch diverging to a different column
                    // Draw a curve from this node's center going down and over to the new branch column
                    elements.push(
                        <path
                            key={`curve-to-child-${row.id}-${childCol}`}
                            d={`M ${x} ${centerY}
                                C ${x} ${centerY + ROW_HEIGHT * 0.4},
                                  ${childX} ${ROW_HEIGHT - ROW_HEIGHT * 0.4},
                                  ${childX} ${ROW_HEIGHT}`}
                            fill="none"
                            stroke={childColor.stroke}
                            strokeWidth={LINE_WIDTH}
                        />
                    );
                }
            }
        }

        // Note: We don't draw "active column" continuation lines for parallel branches
        // In our DFS-ordered rendering, branches are rendered sequentially (all of branch A,
        // then all of branch B). Drawing continuation lines for other columns would be visually
        // incorrect since those branches exist in separate "lanes" of the graph.
        // Each branch is self-contained with its own vertical lines from parent to children.

        // Draw the node dot
        const dotRadius = row.isBranchPoint ? DOT_RADIUS_BRANCH : DOT_RADIUS;
        elements.push(
            <circle
                key={`dot-${row.id}`}
                cx={x}
                cy={centerY}
                r={dotRadius}
                fill={row.isCurrentPath ? color.fill : 'var(--background)'}
                stroke={color.stroke}
                strokeWidth={2}
            />
        );

        return elements;
    }

    return (
        <div className={cn('flex flex-col h-full border-l bg-background', className)}>
            {/* Header */}
            <div className="flex items-center justify-between p-2 border-b">
                <div className="flex items-center gap-2">
                    <GitBranch className="h-4 w-4" />
                    <span className="text-sm font-medium">Graph</span>
                    <span className="text-xs text-muted-foreground">
                        ({graphRows.length} nodes)
                    </span>
                </div>
                <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={onToggle}
                >
                    <PanelRightClose className="h-4 w-4" />
                </Button>
            </div>

            {/* Graph */}
            <ScrollArea className="flex-1" ref={scrollAreaRef}>
                <div className="py-1 leading-none">
                    {visibleRows.map((row, index) => (
                        <GraphRowComponent
                            key={row.id}
                            row={row}
                            rowIndex={index}
                            allRows={graphRows}
                            graphWidth={graphWidth}
                            renderGraphLines={renderGraphLines}
                            onClick={handleRowClick}
                        />
                    ))}
                </div>
            </ScrollArea>
        </div>
    );
}

interface GraphRowComponentProps {
    row: GraphRow;
    rowIndex: number;
    allRows: GraphRow[];
    graphWidth: number;
    renderGraphLines: (row: GraphRow, rowIndex: number, allRows: GraphRow[]) => React.ReactNode;
    onClick: (nodeId: string, isInCurrentPath: boolean) => void;
}

function GraphRowComponent({
    row,
    rowIndex,
    allRows,
    graphWidth,
    renderGraphLines,
    onClick
}: GraphRowComponentProps) {
    if (!row.message) return null;

    const role = row.message.author.role;
    const isSyntheticRoot = row.message.metadata?.is_synthetic_root === true;
    const isVoice = isVoiceMessage(row.message);
    const preview = isSyntheticRoot ? 'Start' : getPreviewText(row.message);
    const color = BRANCH_COLORS[row.branchColorIndex];

    return (
        <Tooltip>
            <TooltipTrigger
                render={<div />}
                id={`graph-node-${row.id}`}
                className={cn(
                    'flex items-center cursor-pointer hover:bg-muted/50 transition-colors w-full text-left',
                    row.isCurrentPath && 'bg-primary/10',
                    !row.isCurrentPath && 'opacity-60 hover:opacity-100',
                    isSyntheticRoot && 'bg-primary/5'
                )}
                style={{ height: ROW_HEIGHT }}
                onClick={() => onClick(row.id, row.isCurrentPath)}
            >
                {/* SVG Graph */}
                <svg
                    width={graphWidth}
                    height={ROW_HEIGHT}
                    className="flex-shrink-0"
                >
                    {renderGraphLines(row, rowIndex, allRows)}
                </svg>

                {/* Message info */}
                <div className="flex-1 min-w-0 flex items-center gap-1.5 pr-2">
                    <RoleIcon
                        role={role}
                        isSyntheticRoot={isSyntheticRoot}
                        className={cn("h-3.5 w-3.5 shrink-0", isSyntheticRoot && "text-primary")}
                        style={!isSyntheticRoot ? { color: color.stroke } : undefined}
                    />
                    {isVoice && <Mic className="h-3 w-3 shrink-0 text-violet-500" />}
                    <span className={cn(
                        "text-xs truncate",
                        isSyntheticRoot ? "font-medium text-primary" : "text-muted-foreground"
                    )}>
                        {preview || `[${role}]`}
                    </span>
                </div>
            </TooltipTrigger>
            <TooltipContent side="left" className="max-w-80">
                <div className="space-y-1">
                    <div className="flex items-center gap-2">
                        <RoleIcon role={role} isSyntheticRoot={isSyntheticRoot} className="h-4 w-4" />
                        <span className="font-medium capitalize">{isSyntheticRoot ? 'Start' : role}</span>
                        {isVoice && (
                            <span className="text-violet-500 text-xs">🎤 Voice</span>
                        )}
                        {row.isBranchPoint && (
                            <span className="text-orange-500 text-xs">⑂ Branch</span>
                        )}
                    </div>
                    <p className="text-sm">{preview || '(empty message)'}</p>
                    {row.message.create_time && (
                        <p className="text-xs text-muted-foreground">
                            {format(new Date(row.message.create_time * 1000), 'MMM d, h:mm a')}
                        </p>
                    )}
                    <p className="text-xs text-muted-foreground opacity-60">
                        {row.isCurrentPath ? 'Click to scroll to message' : 'Click to switch to this branch'}
                    </p>
                </div>
            </TooltipContent>
        </Tooltip>
    );
}
