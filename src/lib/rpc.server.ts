type RpcError = { code?: string | undefined; message: string };

type RpcClient = {
  rpc: (
    functionName: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: RpcError | null }>;
};

export async function callServerRpc<T>(
  client: unknown,
  functionName: string,
  args: Record<string, unknown>,
): Promise<{ data: T | null; error: RpcError | null }> {
  const rpcClient = client as RpcClient;
  return (await rpcClient.rpc(functionName, args)) as { data: T | null; error: RpcError | null };
}
