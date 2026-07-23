// Tree Builder Utilities
// Converts flat mapping structure to navigable tree

import type { Conversation, MappingNode, Message, TreeNode } from '@/types/chatgpt';

export interface ConversationTree {
    root: TreeNode;
    nodeMap: Map<string, TreeNode>;
    currentPath: string[];
    branchPoints: string[];
    maxDepth: number;
    totalNodes: number;
}

// Build a navigable tree from conversation mapping
export function buildConversationTree(conversation: Conversation): ConversationTree {
    const mapping = conversation.mapping;
    const currentNodeId = conversation.current_node;

    // Find root node (parent === null)
    const rootMapping = Object.values(mapping).find(n => n.parent === null);
    if (!rootMapping) {
        throw new Error('No root node found in conversation');
    }

    // Build current path from root to current node
    const currentPath = buildPathToNode(mapping, currentNodeId);
    const currentPathSet = new Set(currentPath);

    // Build branch points (nodes with multiple children)
    const branchPoints = Object.values(mapping)
        .filter(n => n.children.length > 1)
        .map(n => n.id);

    // Recursive tree builder
    const nodeMap = new Map<string, TreeNode>();
    let maxDepth = 0;
    let totalNodes = 0;

    function buildNode(nodeId: string, depth: number, branchIndex: number): TreeNode {
        const mappingNode = mapping[nodeId];
        if (!mappingNode) {
            throw new Error(`Node ${nodeId} not found in mapping`);
        }

        maxDepth = Math.max(maxDepth, depth);
        totalNodes++;

        const treeNode: TreeNode = {
            id: nodeId,
            parentId: mappingNode.parent,
            children: [],
            message: mappingNode.message,
            depth,
            branchIndex,
            isCurrentPath: currentPathSet.has(nodeId)
        };

        nodeMap.set(nodeId, treeNode);

        // Build children
        treeNode.children = mappingNode.children.map((childId, idx) =>
            buildNode(childId, depth + 1, idx)
        );

        return treeNode;
    }

    const root = buildNode(rootMapping.id, 0, 0);

    return {
        root,
        nodeMap,
        currentPath,
        branchPoints,
        maxDepth,
        totalNodes
    };
}

// Build path from root to target node
export function buildPathToNode(
    mapping: Record<string, MappingNode>,
    targetNodeId: string
): string[] {
    const path: string[] = [];
    let currentId: string | null = targetNodeId;

    while (currentId) {
        path.unshift(currentId);
        const mappingNode: MappingNode | undefined = mapping[currentId];
        currentId = mappingNode?.parent || null;
    }

    return path;
}

// Get messages along a path (filters out null messages)
export function getMessagesAlongPath(
    tree: ConversationTree,
    path?: string[]
): Message[] {
    const targetPath = path || tree.currentPath;
    const messages: Message[] = [];

    for (const nodeId of targetPath) {
        const node = tree.nodeMap.get(nodeId);
        if (node?.message) {
            messages.push(node.message);
        }
    }

    return messages;
}

// Helper to check if a message contains AI-generated images
function hasGeneratedImages(msg: Message): boolean {
    if (msg.metadata?.image_gen_title) return true;
    if (msg.content.content_type === 'multimodal_text') {
        const parts = (msg.content as { parts?: unknown[] }).parts || [];
        return parts.some(p =>
            p && typeof p === 'object' &&
            'content_type' in p &&
            (p as { content_type: string }).content_type === 'image_asset_pointer' &&
            'metadata' in p &&
            ((p as { metadata?: { dalle?: unknown } }).metadata?.dalle ||
                (p as { metadata?: { generation?: unknown } }).metadata?.generation)
        );
    }
    return false;
}

// Get visible messages (weight > 0 and not hidden, with exception for image generation)
export function getVisibleMessages(messages: Message[]): Message[] {
    return messages.filter(msg => {
        // Always show messages with generated images, even if weight is 0
        if (hasGeneratedImages(msg)) return true;
        if (msg.weight === 0) return false;
        if (msg.metadata?.is_visually_hidden_from_conversation) return false;
        return true;
    });
}

// Get alternative branches at a node
export function getBranchesAtNode(
    tree: ConversationTree,
    nodeId: string
): TreeNode[] {
    const node = tree.nodeMap.get(nodeId);
    if (!node) return [];

    const parentNode = node.parentId ? tree.nodeMap.get(node.parentId) : null;
    if (!parentNode) return [];

    return parentNode.children;
}

// Navigate to a different branch
export function getPathThroughBranch(
    tree: ConversationTree,
    branchNodeId: string
): string[] {
    const branchNode = tree.nodeMap.get(branchNodeId);
    if (!branchNode) return tree.currentPath;

    // Build path from root to branch node
    const pathToNode: string[] = [];
    let current: TreeNode | undefined = branchNode;

    while (current) {
        pathToNode.unshift(current.id);
        current = current.parentId ? tree.nodeMap.get(current.parentId) : undefined;
    }

    // Continue down the first child path to the end
    let lastNode = branchNode;
    while (lastNode.children.length > 0) {
        // Prefer the path that matches current path, otherwise take first
        const currentPathChild = lastNode.children.find(c =>
            tree.currentPath.includes(c.id)
        );
        lastNode = currentPathChild || lastNode.children[0];
        pathToNode.push(lastNode.id);
    }

    return pathToNode;
}

// Helper to determine if a message is an "agentic" (intermediate) message
function isAgenticMessage(message: Message | null): boolean {
    if (!message) return false;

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

    // Tool messages
    if (message.author.role === 'tool') {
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

// Node structure for layout calculation
interface LayoutNode {
    id: string;
    message: Message | null;
    isCurrentPath: boolean;
    isBranchPoint: boolean;
    depth: number;
    branchIndex: number;
    children: LayoutNode[];
    parent: LayoutNode | null;
    width: number; // subtree width
    x: number;
    y: number;
}

// Build a filtered tree structure for layout
function buildFilteredTree(
    node: TreeNode,
    collapseAgentic: boolean,
    branchPointSet: Set<string>,
    currentPathSet: Set<string>,
    parent: LayoutNode | null = null,
    depth: number = 0
): LayoutNode | null {
    // Determine if this node is on the current path
    const isOnCurrentPath = currentPathSet.has(node.id);

    // Skip nodes without messages (like root)
    if (!node.message) {
        // Process children at same depth
        const childResults: LayoutNode[] = [];
        for (const child of node.children) {
            const result = buildFilteredTree(child, collapseAgentic, branchPointSet, currentPathSet, parent, depth);
            if (result) childResults.push(result);
        }
        // Return first child if any (for root node case)
        if (childResults.length === 1) return childResults[0];
        if (childResults.length > 1) {
            // Create a visible "Start" node to anchor multiple branches
            // This prevents branches from appearing to come from nowhere
            const syntheticRootMessage: Message = {
                id: `${node.id}-synthetic-root`,
                author: { role: 'system', name: null, metadata: {} },
                content: { content_type: 'text', parts: ['Conversation Start'] },
                create_time: null,
                update_time: null,
                status: 'finished_successfully',
                end_turn: null,
                weight: 1,
                metadata: { is_synthetic_root: true },
                recipient: 'all'
            };

            const virtualParent: LayoutNode = {
                id: node.id + '-start',
                message: syntheticRootMessage,
                isCurrentPath: true, // Always on path since it's the root
                isBranchPoint: true, // It's a branch point
                depth: 0,
                branchIndex: 0,
                children: childResults,
                parent: null,
                width: 0,
                x: 0,
                y: 0
            };
            // Update children's depths and parent
            childResults.forEach((c, idx) => {
                c.parent = virtualParent;
                c.depth = 1;
                c.branchIndex = idx;
            });
            return virtualParent;
        }
        return null;
    }

    // Skip agentic messages in collapse mode - pass through to children
    if (collapseAgentic && isAgenticMessage(node.message)) {
        // Collect all non-agentic descendants
        const nonAgenticChildren: LayoutNode[] = [];
        for (const child of node.children) {
            const result = buildFilteredTree(child, collapseAgentic, branchPointSet, currentPathSet, parent, depth);
            if (result) {
                if (result.message === null && result.children.length > 0) {
                    // Virtual parent - take its children
                    nonAgenticChildren.push(...result.children);
                } else {
                    nonAgenticChildren.push(result);
                }
            }
        }

        // Return based on how many children we found
        if (nonAgenticChildren.length === 0) return null;
        if (nonAgenticChildren.length === 1) return nonAgenticChildren[0];

        // Multiple children at root level - create a visible synthetic "Start" node
        // This prevents branches from appearing to come from nowhere
        if (parent === null) {
            const syntheticRootMessage: Message = {
                id: `${node.id}-synthetic-root`,
                author: { role: 'system', name: null, metadata: {} },
                content: { content_type: 'text', parts: ['Conversation Start'] },
                create_time: null,
                update_time: null,
                status: 'finished_successfully',
                end_turn: null,
                weight: 1,
                metadata: { is_synthetic_root: true },
                recipient: 'all'
            };

            const syntheticParent: LayoutNode = {
                id: node.id + '-start',
                message: syntheticRootMessage,
                isCurrentPath: true,
                isBranchPoint: true,
                depth: 0,
                branchIndex: 0,
                children: nonAgenticChildren,
                parent: null,
                width: 0,
                x: 0,
                y: 0
            };
            nonAgenticChildren.forEach((c, idx) => {
                c.parent = syntheticParent;
                c.depth = 1;
                c.branchIndex = idx;
            });
            return syntheticParent;
        }

        // Not at root level - create invisible virtual parent
        const virtualParent: LayoutNode = {
            id: node.id + '-virtual',
            message: null,
            isCurrentPath: false,
            isBranchPoint: false,
            depth: depth - 1,
            branchIndex: 0,
            children: nonAgenticChildren,
            parent: parent,
            width: 0,
            x: 0,
            y: 0
        };
        nonAgenticChildren.forEach(c => c.parent = virtualParent);
        return virtualParent;
    }

    // Create node for this message
    const layoutNode: LayoutNode = {
        id: node.id,
        message: node.message,
        isCurrentPath: isOnCurrentPath,
        isBranchPoint: branchPointSet.has(node.id),
        depth,
        branchIndex: node.branchIndex,
        children: [],
        parent,
        width: 1,
        x: 0,
        y: 0
    };

    // Process children
    for (const child of node.children) {
        const childNode = buildFilteredTree(child, collapseAgentic, branchPointSet, currentPathSet, layoutNode, depth + 1);
        if (childNode) {
            layoutNode.children.push(childNode);
        }
    }

    return layoutNode;
}

// Calculate subtree widths (bottom-up)
function calculateWidths(node: LayoutNode): number {
    if (node.children.length === 0) {
        node.width = 1;
        return 1;
    }

    let totalWidth = 0;
    for (const child of node.children) {
        totalWidth += calculateWidths(child);
    }
    node.width = totalWidth;
    return totalWidth;
}

// Position nodes (top-down) with proper centering
function positionNodes(node: LayoutNode, startX: number, nodeWidth: number, nodeHeight: number): void {
    // Position this node at the center of its allocated space
    node.x = startX + (node.width * nodeWidth) / 2 - nodeWidth / 2;
    node.y = node.depth * nodeHeight;

    // Position children
    let childStartX = startX;
    for (const child of node.children) {
        positionNodes(child, childStartX, nodeWidth, nodeHeight);
        childStartX += child.width * nodeWidth;
    }
}

// Collect all nodes and edges from layout tree
function collectNodesAndEdges(node: LayoutNode): {
    nodes: Array<{
        id: string;
        x: number;
        y: number;
        message: Message | null;
        isCurrentPath: boolean;
        isBranchPoint: boolean;
        depth: number;
        branchIndex: number;
    }>;
    edges: Array<{
        id: string;
        source: string;
        target: string;
        isCurrentPath: boolean;
    }>;
} {
    const nodes: Array<{
        id: string;
        x: number;
        y: number;
        message: Message | null;
        isCurrentPath: boolean;
        isBranchPoint: boolean;
        depth: number;
        branchIndex: number;
    }> = [];

    const edges: Array<{
        id: string;
        source: string;
        target: string;
        isCurrentPath: boolean;
    }> = [];

    function traverse(n: LayoutNode): void {
        // Only add nodes with messages (skip virtual nodes)
        if (n.message !== null) {
            nodes.push({
                id: n.id,
                x: n.x,
                y: n.y,
                message: n.message,
                isCurrentPath: n.isCurrentPath,
                isBranchPoint: n.isBranchPoint,
                depth: n.depth,
                branchIndex: n.branchIndex
            });
        }

        // Add edges to children
        for (const child of n.children) {
            // Find the actual source (skip virtual nodes)
            const sourceId = n.message !== null ? n.id : (n.parent?.id || n.id);
            if (child.message !== null) {
                edges.push({
                    id: `${sourceId}-${child.id}`,
                    source: sourceId,
                    target: child.id,
                    isCurrentPath: n.isCurrentPath && child.isCurrentPath
                });
            }
            traverse(child);
        }
    }

    traverse(node);
    return { nodes, edges };
}

// Flatten tree for visualization with proper centering
export function flattenTreeForVisualization(
    tree: ConversationTree,
    collapseAgentic: boolean = false,
    currentPath?: string[]
): {
    nodes: Array<{
        id: string;
        x: number;
        y: number;
        message: Message | null;
        isCurrentPath: boolean;
        isBranchPoint: boolean;
        depth: number;
        branchIndex: number;
    }>;
    edges: Array<{
        id: string;
        source: string;
        target: string;
        isCurrentPath: boolean;
    }>;
} {
    // Node width matches w-44 (176px) + gap
    const NODE_WIDTH = 200;
    const NODE_HEIGHT = 120;

    const branchPointSet = new Set(tree.branchPoints);
    // Use provided currentPath or fall back to tree's currentPath
    const actualCurrentPath = new Set(currentPath || tree.currentPath);

    // Build filtered tree structure
    const layoutRoot = buildFilteredTree(tree.root, collapseAgentic, branchPointSet, actualCurrentPath);

    if (!layoutRoot) {
        return { nodes: [], edges: [] };
    }

    // Calculate subtree widths
    calculateWidths(layoutRoot);

    // Position nodes starting from x=0
    positionNodes(layoutRoot, 0, NODE_WIDTH, NODE_HEIGHT);

    // Collect nodes and edges
    const result = collectNodesAndEdges(layoutRoot);

    // Filter out any edges with invalid sources
    const validNodeIds = new Set(result.nodes.map(n => n.id));
    result.edges = result.edges.filter(e => validNodeIds.has(e.source) && validNodeIds.has(e.target));

    return result;
}

// Get summary statistics for a tree
export function getTreeStats(tree: ConversationTree): {
    totalNodes: number;
    maxDepth: number;
    branchCount: number;
    messageCount: number;
    userMessageCount: number;
    assistantMessageCount: number;
} {
    let messageCount = 0;
    let userMessageCount = 0;
    let assistantMessageCount = 0;

    for (const node of tree.nodeMap.values()) {
        if (node.message) {
            messageCount++;
            if (node.message.author.role === 'user') userMessageCount++;
            if (node.message.author.role === 'assistant') assistantMessageCount++;
        }
    }

    return {
        totalNodes: tree.totalNodes,
        maxDepth: tree.maxDepth,
        branchCount: tree.branchPoints.length,
        messageCount,
        userMessageCount,
        assistantMessageCount
    };
}
