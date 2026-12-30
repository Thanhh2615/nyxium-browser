export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export declare const FILTERED_PLAYWRIGHT_TOOLS: ReadonlySet<string>;
export declare const PLAYWRIGHT_CAPABILITIES: readonly string[];
export declare const NYXIUM_MCP_TOOLS: readonly McpToolDefinition[];
export declare const NYXIUM_TOOL_TO_METHOD: Readonly<Record<string, string>>;
