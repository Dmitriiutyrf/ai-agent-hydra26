import GrpcBridge from './grpc_bridge.js';

function startGrpcBridge(port, arbitrageBot) {
  const grpcBridge = new GrpcBridge(port);
  grpcBridge.setController({
    allocateJob: (spec) => {
      const orderId = arbitrageBot.submitOrder(
        `GRPC-${spec.tenantId}`,
        spec,
        spec.bidPrice || 0
      );
      return {
        job_id: orderId,
        status: 'QUEUED',
        assigned_nodes: []
      };
    }
  });
  grpcBridge.start();
  return grpcBridge;
}

export default { startGrpcBridge };
