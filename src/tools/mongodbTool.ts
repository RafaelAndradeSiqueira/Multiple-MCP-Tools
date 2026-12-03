export const getMongoDBTool = () => {
  return {
    MongoDB: {
      transport: 'stdio' as const,
      command: 'node',
      args: ['node_modules/mongodb-mcp-server/dist/esm/index.js'],
      env: {
        MDB_MCP_CONNECTION_STRING: 'mongodb://localhost:27017/dataprocessing',
      },
    },
  };
};
