/**
 * ENGLISH_IDENTIFIER: grpc_bridge_implementation
 * WHEN_TO_CALL: on_startup if GRPC_ENABLED=true
 */

// [ENGINEERING_PROVE]
// gRPC Bridge Interface (The Scale)
// Protocol Buffers Schema (proto3)
// Implementation: @grpc/grpc-js + @grpc/proto-loader

import grpc from '@grpc/grpc-js';
import protoLoader from '@grpc/proto-loader';
import path from 'path';
import crypto from 'crypto';
import KernelLogger from '../agent/logger.js';
import { fileURLToPath } from 'url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class GrpcBridge {
    constructor(port = 50051) {
        this.port = port;
        this.protoPath = path.join(__dirname, 'hydra.proto');
        this.controller = null; // Reference to Server Logic
        
        // Load Proto Sync
        const packageDefinition = protoLoader.loadSync(
            this.protoPath,
            {
                keepCase: true,
                longs: String,
                enums: String,
                defaults: true,
                oneofs: true
            }
        );
        this.protoDescriptor = grpc.loadPackageDefinition(packageDefinition);
    }

    setController(ctrl) {
        this.controller = ctrl;
    }

    start() {
        if (!this.controller) {
            KernelLogger.log('WARN', '[gRPC] No controller bound. Starting in read-only mode.');
        }

        try {
            KernelLogger.log('INFO', '[gRPC] Initializing Bridge...');
            
            // Validate proto descriptor
            if (!this.protoDescriptor || !this.protoDescriptor.hydra) {
                throw new Error('Proto descriptor invalid structure');
            }

            const server = new grpc.Server();
            // [SECURITY] Interceptor / Middleware for API Key
            const wrapAuth = (handler) => {
                return (call, callback) => {
                    const metadata = call.metadata.getMap();
                    const apiKey = metadata['x-api-key'];
                    const expectedKey = process.env.GRPC_API_KEY;
                    
                    // [SECURITY] Constant Time Comparison
                    // 1. Check existence and length
                    if (!apiKey || !expectedKey || apiKey.length !== expectedKey.length) {
                         // Fail early
                    } else if (crypto.timingSafeEqual(Buffer.from(apiKey), Buffer.from(expectedKey))) {
                         // Success
                         if (callback) {
                             handler(call, callback);
                         } else {
                             handler(call);
                         }
                         return;
                    }
                    
                    // Failure
                    KernelLogger.log('WARN', `[gRPC] Unauthorized Access Attempt from ${call.getPeer()}`);
                    const error = {
                        code: grpc.status.UNAUTHENTICATED,
                        details: 'Missing or Invalid API Key'
                    };
                    
                    if (callback) {
                        callback(error);
                    } else {
                        call.emit('error', error);
                    }
                };
            };

            server.addService(this.protoDescriptor.hydra.v1.ComputeGrid.service, {
                RequestAllocation: wrapAuth((call, callback) => this.requestAllocation(call, callback)),
                StreamStatus: wrapAuth((call) => this.streamStatus(call))
            });

            server.bindAsync(`0.0.0.0:${this.port}`, grpc.ServerCredentials.createInsecure(), (err, port) => {
                if (err) {
                    KernelLogger.log('ERROR', `[gRPC] Bind failed: ${err.message}`);
                    return;
                }
                KernelLogger.log('INFO', `[gRPC] Listening on port ${port}`);
                // server.start(); // Not needed in @grpc/grpc-js
            });

        } catch (e) {
            KernelLogger.log('ERROR', `[gRPC] Fatal Error: ${e.message}`);
        }
    }

    // RPC: RequestAllocation
    requestAllocation(call, callback) {
        const req = call.request;
        KernelLogger.log('INFO', `[gRPC] Pod Request from ${req.tenant_id}: ${req.docker_image} (${req.required_gpus} GPUs)`);
        KernelLogger.log('INFO', `[gRPC] Payment Offer: ${req.bid_price} ${req.payment_token || 'USDT'}/hr`);
        
        if (this.controller) {
            try {
                // Map proto fields to internal spec
                const spec = {
                    tenantId: req.tenant_id,
                    requiredGpus: req.required_gpus,
                    minVram: req.min_vram,
                    dockerImage: req.docker_image,
                    env: req.env_vars,
                    ports: req.ports,
                    paymentToken: req.payment_token || 'USDT',
                    bidPrice: req.bid_price
                };

                const result = this.controller.allocateJob(spec);
                callback(null, result);
            } catch (e) {
                KernelLogger.log('ERROR', `[gRPC] Allocation/Queue Failed: ${e.message}`);
                callback({
                    code: grpc.status.RESOURCE_EXHAUSTED,
                    details: 'No suitable nodes or queue full'
                });
            }
        } else {
             // Fallback Mock Logic
             const jobId = `JOB-${Date.now()}`;
             callback(null, {
                 job_id: jobId,
                 assigned_nodes: ['NODE_MOCK_1'],
                 status: 'MOCK'
             });
        }
    }

    // RPC: StreamStatus
    streamStatus(call) {
        const req = call.request;
        KernelLogger.log('INFO', `[gRPC] Status Stream Started for ${req.job_id}`);
        
        // Mock Stream: Send status every 1s
        let count = 0;
        const interval = setInterval(() => {
            if (count > 5 || call.cancelled) {
                clearInterval(interval);
                call.end();
                return;
            }
            
            call.write({
                node_id: 'NODE_MOCK_1',
                gpu_load: Math.random() * 100,
                temp: 65 + Math.random() * 10
            });
            count++;
        }, 1000);
    }
}

export default GrpcBridge;
