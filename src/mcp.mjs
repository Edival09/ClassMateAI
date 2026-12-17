#!/usr/bin/env node
// Server MCP (stdio) per Claude Desktop / Claude Code. Gli strumenti stanno in tools.mjs.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { TOOLS, istruzioni, ToolError } from './tools.mjs';
import { openDb } from './db.mjs';
import { leggiStudente } from './studente.mjs';

function datiStudente() { const db = openDb(); try { return leggiStudente(db); } finally { db.close(); } }

const server = new McpServer({ name: 'classmate-ai', version: '0.2.0' }, { instructions: istruzioni(datiStudente()) });

for (const t of TOOLS) {
  server.registerTool(t.name, { title: t.title, description: t.description, inputSchema: t.shape }, async (args) => {
    try {
      return { content: [{ type: 'text', text: JSON.stringify(await t.run(args), null, 1) }] };
    } catch (e) {
      return { isError: true, content: [{ type: 'text', text: e instanceof ToolError ? e.message : `Errore: ${e.message}` }] };
    }
  });
}

await server.connect(new StdioServerTransport());
