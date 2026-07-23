// ChatGPT Export Data Types
// Comprehensive types for the ChatGPT conversation export format

export type ChatGPTExport = Conversation[];

export interface Conversation {
    id: string;
    conversation_id?: string;
    title: string;
    create_time: number;
    update_time: number;
    current_node: string;
    mapping: Record<string, MappingNode>;
    default_model_slug: string;
    gizmo_id: string | null;
    gizmo_type?: string | null;
    is_archived: boolean;
    is_starred?: boolean | null;
    is_do_not_remember?: boolean;
    is_study_mode?: boolean;
    is_read_only?: boolean | null;
    memory_scope?: string;
    moderation_results?: unknown[];
    safe_urls?: string[];
    blocked_urls?: string[];
    plugin_ids?: string[] | null;
    disabled_tool_ids?: string[];
    voice?: unknown | null;
    async_status?: unknown | null;
    context_scopes?: unknown | null;
    conversation_origin?: unknown | null;
    conversation_template_id?: string | null;
}

export interface MappingNode {
    id: string;
    parent: string | null;
    children: string[];
    message: Message | null;
}

export interface Message {
    id: string;
    author: Author;
    content: MessageContent;
    create_time: number | null;
    update_time: number | null;
    status: 'finished_successfully' | 'in_progress' | string;
    end_turn?: boolean | null;
    weight: number;
    metadata: MessageMetadata;
    recipient: string;
    channel?: string | null;
}

export interface Author {
    role: 'user' | 'assistant' | 'system' | 'tool';
    name?: string | null;
    metadata?: {
        real_author?: string;
        [key: string]: unknown;
    };
}

export type MessageContent =
    | TextContent
    | CodeContent
    | ThoughtsContent
    | ReasoningRecapContent
    | MultimodalContent
    | ExecutionOutputContent
    | TetherBrowsingDisplayContent
    | TetherQuoteContent
    | SystemErrorContent
    | ComputerOutputContent
    | UserEditableContextContent;

export interface TextContent {
    content_type: 'text';
    parts: MultimodalPart[];
}

export interface ImagePart {
    asset_pointer: string;
    size_bytes?: number;
    width?: number;
    height?: number;
    fovea?: unknown;
    metadata?: unknown;
}

// Image asset pointer with DALL-E generation metadata (used in multimodal_text)
export interface ImageAssetPointerPart {
    content_type: 'image_asset_pointer';
    asset_pointer: string;
    size_bytes?: number;
    width?: number;
    height?: number;
    fovea?: unknown | null;
    metadata?: ImageAssetPointerMetadata | null;
}

export interface ImageAssetPointerMetadata {
    dalle?: DalleMetadata;
    generation?: ImageGenerationMetadata;
    gizmo?: unknown | null;
    container_pixel_height?: number;
    container_pixel_width?: number;
    sanitized?: boolean;
    asset_pointer_link?: string | null;
    watermarked_asset_pointer?: string | null;
    is_no_auth_placeholder?: boolean | null;
}

export interface DalleMetadata {
    gen_id: string;
    prompt: string;
    seed?: number | null;
    parent_gen_id?: string | null;
    edit_op?: string | null;
    serialization_title?: string;
}

export interface ImageGenerationMetadata {
    gen_id: string;
    gen_size: string;
    seed?: number | null;
    parent_gen_id?: string | null;
    height: number;
    width: number;
    transparent_background?: boolean;
    serialization_title?: string;
    orientation?: 'square' | 'portrait' | 'landscape';
}

export interface AudioTranscriptionPart {
    content_type: 'audio_transcription';
    text: string;
    direction?: 'in' | 'out';
    decoding_id?: string | null;
}

export interface AudioAssetPointerPart {
    content_type: 'audio_asset_pointer' | 'real_time_user_audio_video_asset_pointer';
    asset_pointer?: string;
    audio_asset_pointer?: {
        asset_pointer: string;
        size_bytes?: number;
        format?: string;
    };
    expiry_datetime?: string;
}

export type MultimodalPart = string | ImagePart | ImageAssetPointerPart | AudioTranscriptionPart | AudioAssetPointerPart | unknown;

export interface CodeContent {
    content_type: 'code';
    text: string;
    language?: string;
    response_format_name?: string;
}

export interface ThoughtsContent {
    content_type: 'thoughts';
    thoughts: Thought[];
    source_analysis_msg_id?: string;
}

export interface Thought {
    chunks?: string[];
    content: string;
    summary?: string;
    finished?: boolean;
}

export interface ReasoningRecapContent {
    content_type: 'reasoning_recap';
    recap: string;
}

export interface MultimodalContent {
    content_type: 'multimodal_text';
    parts: MultimodalPart[];
}

export interface ExecutionOutputContent {
    content_type: 'execution_output';
    text: string;
}

export interface TetherBrowsingDisplayContent {
    content_type: 'tether_browsing_display';
    result: string;
    summary?: string;
}

export interface TetherQuoteContent {
    content_type: 'tether_quote';
    url: string;
    domain: string;
    text: string;
    title: string;
}

export interface SystemErrorContent {
    content_type: 'system_error';
    name: string;
    text: string;
}

export interface ComputerOutputContent {
    content_type: 'computer_output';
    computer_id: string;
    screenshot?: {
        content_type: 'image_asset_pointer';
        asset_pointer: string;
        size_bytes?: number;
        width?: number;
        height?: number;
    };
    tether_id?: number;
    state?: {
        type: string;
        id: string;
        os_type?: string;
        os_name?: string;
        os_version?: string;
        target_type?: string;
        target_name?: string;
        installed_software?: string[];
    };
}

export interface UserEditableContextContent {
    content_type: 'user_editable_context';
    user_profile: string;
}

export interface MessageMetadata {
    model_slug?: string;
    default_model_slug?: string;
    message_type?: string;
    parent_id?: string;
    request_id?: string;
    turn_exchange_id?: string;
    is_complete?: boolean;
    finish_details?: FinishDetails;
    thinking_effort?: string;
    reasoning_status?: 'is_reasoning' | 'reasoning_ended' | string;
    reasoning_title?: string;
    finished_duration_sec?: number;
    citations?: Citation[];
    content_references?: ContentReference[];
    search_result_groups?: SearchResultGroup[];
    search_queries?: string[];
    safe_urls?: string[];
    is_visually_hidden_from_conversation?: boolean;
    attachments?: Attachment[];
    voice_mode_message?: boolean;
    real_time_audio_has_video?: boolean;
    // Image generation metadata
    image_gen_title?: string;
    [key: string]: unknown;
}

export interface FinishDetails {
    type: string;
    stop_tokens?: number[];
}

export interface Citation {
    start_ix: number;
    end_ix: number;
    citation_format_type: string;
    metadata?: unknown;
}

export interface ContentReference {
    type: 'grouped_webpages' | 'webpage' | 'webpage_extended' | 'file' | 'image_v2' | 'product' | 'nav_list' | 'image_group' | 'alt_text' | string;
    matched_text?: string;
    start_idx?: number;
    end_idx?: number;
    items?: WebpageItem[] | NavListItem[];
    safe_urls?: string[];
    url?: string;
    title?: string;
    // File-specific fields
    name?: string;
    id?: string;
    source?: string;
    snippet?: string;
    cloud_doc_url?: string;
    // Webpage extended fields (deep research GitHub citations)
    attribution?: string;
    pub_date?: string | null;
    icon_type?: string | null;
    // Image-specific fields (type: 'image_v2')
    images?: ImageItem[] | ImageGroupImage[];
    alt?: string;
    prompt_text?: string;
    // Product-specific fields (type: 'product')
    product?: ProductInfo;
    render_as?: 'hero' | 'block';
    // Nav list fields (type: 'nav_list')
    refs?: RefId[];
    user_time_zone?: string;
    // Image group fields (type: 'image_group')
    layout?: 'carousel' | 'grid';
    aspect_ratio?: string;
    optimistic_image_results?: unknown;
}

export interface ProductInfo {
    id: string;
    title: string;
    url: string;
    merchants?: string;
    price?: string;
    description?: string | null;
    image_urls?: string[];
    num_reviews?: number | null;
    rating?: number | null;
    offers?: ProductOffer[];
}

export interface ProductOffer {
    merchant_name: string;
    merchant_subtitle?: string | null;
    product_name: string;
    url: string;
    price?: string;
    original_price?: string | null;
    available?: boolean;
}

export interface ImageItem {
    url: string;            // Source page URL
    content_url: string;    // Full-size image URL
    thumbnail_url: string;  // Thumbnail image URL
    preview_url?: string | null;
    title: string;
    content_size?: {
        width: number;
        height: number;
    };
    thumbnail_size?: {
        width: number;
        height: number;
    };
    attribution?: string;
}

export interface WebpageItem {
    title: string;
    url: string;
    attribution: string;
    snippet?: string;
    pub_date?: number;
    thumbnail_url?: string;
}

export interface NavListItem {
    title: string;
    url: string;
    thumbnail_url?: string;
    pub_date?: number;
    attribution: string;
}

export interface RefId {
    turn_index: number;
    ref_type: 'news' | 'search' | string;
    ref_index: number;
}

export interface ImageGroupImage {
    image_result: {
        url: string;
        content_url: string;
        thumbnail_url: string;
        title: string;
        content_size?: { width: number; height: number };
        thumbnail_size?: { width: number; height: number };
        thumbnail_crop_info?: { center_x_percent: number; center_y_percent: number };
        show_url?: boolean;
    };
    image_ref_id?: string | null;
    image_search_query?: string;
    image_search_system?: string | null;
}

export interface SearchResultGroup {
    domain: string;
    entries: SearchEntry[];
}

export interface SearchEntry {
    url: string;
    title: string;
    snippet: string;
}

export interface Attachment {
    id: string;
    name: string;
    size?: number;
    mime_type?: string;
    width?: number;
    height?: number;
}

// Parsed/Processed types for internal use

export interface ParsedConversation {
    id: string;
    title: string;
    createTime: Date;
    updateTime: Date;
    model: string;
    gizmoId: string | null;
    isArchived: boolean;
    isStarred: boolean;
    messageCount: number;
    userMessageCount: number;
    assistantMessageCount: number;
    wordCount: number;
    branchCount: number;
    maxDepth: number;
    hasThinking: boolean;
    thinkingDuration: number;
    hasWebSearch: boolean;
    hasCodeExecution: boolean;
    rootNodeId: string;
    currentNodeId: string;
}

export interface TreeNode {
    id: string;
    parentId: string | null;
    children: TreeNode[];
    message: Message | null;
    depth: number;
    branchIndex: number;
    isCurrentPath: boolean;
}

export interface ConversationStats {
    totalConversations: number;
    totalMessages: number;
    totalUserMessages: number;
    totalAssistantMessages: number;
    totalWords: number;
    totalCharacters: number;
    avgMessagesPerConversation: number;
    avgWordsPerMessage: number;
    totalThinkingTime: number;
    modelsUsed: Record<string, number>;
    gizmoUsage: Record<string, number>;
    hourlyActivity: number[];
    dailyActivity: Record<string, number>;
    monthlyActivity: Record<string, number>;
    conversationsByLength: { range: string; count: number }[];
    topWords: { word: string; count: number }[];
    featureUsage: {
        webSearch: number;
        codeExecution: number;
        thinking: number;
        imageGeneration: number;
        fileUpload: number;
    };
}

// Search and filter types

export interface ConversationFilter {
    search: string;
    model: string[];
    dateRange: [Date | null, Date | null];
    hasThinking: boolean | null;
    hasWebSearch: boolean | null;
    hasCodeExecution: boolean | null;
    isArchived: boolean | null;
    isStarred: boolean | null;
    sortBy: 'date' | 'title' | 'messages' | 'words';
    sortOrder: 'asc' | 'desc';
}

export interface SearchResult {
    conversationId: string;
    conversationTitle: string;
    messageId: string;
    content: string;
    role: string;
    timestamp: Date | null;
    matchedText: string;
    context: string;
}
