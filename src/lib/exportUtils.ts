// Conversation Export Utilities
// Export conversations to HTML, Markdown, and JSON formats

import type { Conversation, Message } from '@/types/chatgpt';
import { format } from 'date-fns';

// Extract text content from message
function extractText(message: Message): string {
    const content = message.content;

    switch (content.content_type) {
        case 'text':
        case 'multimodal_text': {
            const parts = (content as { parts?: unknown[] }).parts || [];
            return parts.map(p => {
                if (typeof p === 'string') return p;
                if (p && typeof p === 'object' && 'content_type' in p &&
                    (p as { content_type: string }).content_type === 'audio_transcription' &&
                    'text' in p) {
                    return (p as { text: string }).text;
                }
                return '';
            }).filter(t => t.length > 0).join('\n');
        }
        case 'code':
            return (content as { text: string }).text || '';
        case 'thoughts':
            return (content as { thoughts?: { content: string }[] }).thoughts?.map(t => t.content).join('\n') || '';
        case 'reasoning_recap':
            return (content as { recap: string }).recap || '';
        case 'execution_output':
            return (content as { text: string }).text || '';
        default:
            return '';
    }
}

// Build all branches in the conversation tree
interface BranchPath {
    messages: Message[];
    branchLabel: string;
}

function buildAllBranches(conversation: Conversation): BranchPath[] {
    const mapping = conversation.mapping;
    const branches: BranchPath[] = [];

    // Find root node
    const rootId = Object.keys(mapping).find(id => mapping[id].parent === null);
    if (!rootId) return branches;

    // Recursive function to traverse all paths
    function traverse(nodeId: string, path: Message[], branchPrefix: string): void {
        const node = mapping[nodeId];
        if (!node) return;

        // Add message to path if exists
        const currentPath = node.message ? [...path, node.message] : [...path];

        if (node.children.length === 0) {
            // Leaf node - this is a complete path
            branches.push({
                messages: currentPath,
                branchLabel: branchPrefix || 'main'
            });
        } else if (node.children.length === 1) {
            // Single child - continue on same branch
            traverse(node.children[0], currentPath, branchPrefix);
        } else {
            // Multiple children - branch point
            node.children.forEach((childId, idx) => {
                const newPrefix = branchPrefix
                    ? `${branchPrefix}.${idx + 1}`
                    : `branch-${idx + 1}`;
                traverse(childId, currentPath, newPrefix);
            });
        }
    }

    traverse(rootId, [], '');

    return branches;
}

// Export to Markdown
export function exportToMarkdown(conversation: Conversation): string {
    const branches = buildAllBranches(conversation);
    let md = '';

    // Header
    md += `# ${conversation.title}\n\n`;
    md += `**Created:** ${format(new Date(conversation.create_time * 1000), 'MMMM d, yyyy h:mm a')}\n`;
    md += `**Model:** ${conversation.default_model_slug || 'Unknown'}\n`;
    md += `**Branches:** ${branches.length}\n\n`;
    md += `---\n\n`;

    // Each branch
    branches.forEach((branch, branchIdx) => {
        if (branches.length > 1) {
            md += `## Branch: ${branch.branchLabel}\n\n`;
        }

        branch.messages.forEach(msg => {
            // Skip hidden messages
            if (msg.metadata?.is_visually_hidden_from_conversation) return;

            const role = msg.author.role;
            const text = extractText(msg);
            const isVoice = msg.metadata?.voice_mode_message;

            if (!text && role !== 'user') return;

            const roleLabel = role.charAt(0).toUpperCase() + role.slice(1);
            const voiceIndicator = isVoice ? ' 🎤' : '';
            const timestamp = msg.create_time
                ? ` *(${format(new Date(msg.create_time * 1000), 'h:mm a')})*`
                : '';

            md += `### ${roleLabel}${voiceIndicator}${timestamp}\n\n`;
            md += `${text}\n\n`;
        });

        if (branchIdx < branches.length - 1) {
            md += `---\n\n`;
        }
    });

    return md;
}

// Export to HTML
export function exportToHTML(conversation: Conversation): string {
    const branches = buildAllBranches(conversation);

    let html = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(conversation.title)}</title>
    <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            line-height: 1.6;
            background: #f5f5f5;
            padding: 20px;
        }
        .container { max-width: 900px; margin: 0 auto; }
        header {
            background: white;
            padding: 20px;
            border-radius: 8px;
            margin-bottom: 20px;
            box-shadow: 0 2px 4px rgba(0,0,0,0.1);
        }
        h1 { color: #333; margin-bottom: 10px; }
        .meta { color: #666; font-size: 14px; }
        .branch { margin-bottom: 30px; }
        .branch-title {
            font-size: 18px;
            font-weight: 600;
            color: #555;
            margin-bottom: 15px;
            padding: 10px;
            background: #e9ecef;
            border-radius: 4px;
        }
        .message {
            background: white;
            padding: 15px;
            margin-bottom: 10px;
            border-radius: 8px;
            box-shadow: 0 1px 3px rgba(0,0,0,0.1);
        }
        .message.user {
            background: #0066cc;
            color: white;
            margin-left: 50px;
        }
        .message.assistant { margin-right: 50px; }
        .message.system {
            background: #fff3cd;
            border-left: 4px solid #ffc107;
        }
        .message.tool {
            background: #cce5ff;
            border-left: 4px solid #0066cc;
        }
        .role {
            font-weight: 600;
            font-size: 12px;
            text-transform: uppercase;
            margin-bottom: 8px;
            display: flex;
            align-items: center;
            gap: 8px;
        }
        .message.user .role { color: rgba(255,255,255,0.8); }
        .role .voice { color: #9333ea; }
        .message.user .role .voice { color: #c4b5fd; }
        .timestamp {
            font-weight: normal;
            font-size: 11px;
            opacity: 0.7;
        }
        .content { white-space: pre-wrap; }
        code {
            background: rgba(0,0,0,0.1);
            padding: 2px 5px;
            border-radius: 3px;
            font-family: 'Monaco', 'Consolas', monospace;
        }
        pre {
            background: #1e1e1e;
            color: #d4d4d4;
            padding: 15px;
            border-radius: 4px;
            overflow-x: auto;
            margin: 10px 0;
        }
    </style>
</head>
<body>
    <div class="container">
        <header>
            <h1>${escapeHtml(conversation.title)}</h1>
            <div class="meta">
                <p><strong>Created:</strong> ${format(new Date(conversation.create_time * 1000), 'MMMM d, yyyy h:mm a')}</p>
                <p><strong>Model:</strong> ${conversation.default_model_slug || 'Unknown'}</p>
                <p><strong>Branches:</strong> ${branches.length}</p>
            </div>
        </header>
`;

    branches.forEach((branch) => {
        html += `        <div class="branch">\n`;

        if (branches.length > 1) {
            html += `            <div class="branch-title">Branch: ${escapeHtml(branch.branchLabel)}</div>\n`;
        }

        branch.messages.forEach(msg => {
            if (msg.metadata?.is_visually_hidden_from_conversation) return;

            const role = msg.author.role;
            const text = extractText(msg);
            const isVoice = msg.metadata?.voice_mode_message;

            if (!text && role !== 'user') return;

            const roleLabel = role.charAt(0).toUpperCase() + role.slice(1);
            const voiceIndicator = isVoice ? '<span class="voice">🎤 Voice</span>' : '';
            const timestamp = msg.create_time
                ? `<span class="timestamp">${format(new Date(msg.create_time * 1000), 'h:mm a')}</span>`
                : '';

            html += `            <div class="message ${role}">\n`;
            html += `                <div class="role">${roleLabel} ${voiceIndicator} ${timestamp}</div>\n`;
            html += `                <div class="content">${escapeHtml(text)}</div>\n`;
            html += `            </div>\n`;
        });

        html += `        </div>\n`;
    });

    html += `    </div>
</body>
</html>`;

    return html;
}

// Export to JSON (clean format)
export function exportToJSON(conversation: Conversation): string {
    const branches = buildAllBranches(conversation);

    const exportData = {
        title: conversation.title,
        id: conversation.id,
        created: new Date(conversation.create_time * 1000).toISOString(),
        updated: new Date(conversation.update_time * 1000).toISOString(),
        model: conversation.default_model_slug,
        voice: conversation.voice,
        branches: branches.map(branch => ({
            label: branch.branchLabel,
            messages: branch.messages
                .filter(msg => !msg.metadata?.is_visually_hidden_from_conversation)
                .map(msg => ({
                    id: msg.id,
                    role: msg.author.role,
                    name: msg.author.name,
                    content_type: msg.content.content_type,
                    text: extractText(msg),
                    timestamp: msg.create_time ? new Date(msg.create_time * 1000).toISOString() : null,
                    model: msg.metadata?.model_slug,
                    isVoice: msg.metadata?.voice_mode_message || false
                }))
        })),
        // Also include raw data
        raw: conversation
    };

    return JSON.stringify(exportData, null, 2);
}

// Escape HTML special characters
function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// Download helper
export function downloadFile(content: string, filename: string, mimeType: string): void {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

// Sanitize filename
export function sanitizeFilename(name: string): string {
    return name
        .replace(/[<>:"/\\|?*]/g, '')
        .replace(/\s+/g, '_')
        .slice(0, 100);
}
