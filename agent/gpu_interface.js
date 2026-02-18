/**
 * ENGLISH_IDENTIFIER: gpu_hardware_bridge
 * WHEN_TO_CALL: gpu_monitoring_cycle
 */
import { exec } from 'child_process';
import KernelLogger from './logger.js';

// [ENGINEERING_PROVE]
// GPU Interface Logic:
// 1. Query: nvidia-smi --query-gpu=index,name,memory.total,utilization.gpu --format=csv,noheader,nounits
// 2. Parser: CSV -> Object Map
// 3. Fallback: If no nvidia-smi, return NULL_DEVICE (Simulated Mode for Dev)
// Memory Layout:
// [0x00: DeviceCount (Int8)]
// [0x01: VRAM_Total (Int32)] in MB

class GpuInterface {
    constructor() {
        this.devices = [];
        this.lastUpdate = 0;
    }

    async scan() {
        return new Promise((resolve) => {
            if ((process.env.TEST_MODE === 'true' || process.env.MOCK_GPU === 'true') && process.env.NODE_ENV !== 'production') {
                this.devices = [{
                    index: 0,
                    name: 'NVIDIA GeForce RTX 4090 (SIMULATED)',
                    memory: 24000,
                    load: 65,
                    temp: 55,
                    power: 200,
                    driver: 'sim'
                }];
                resolve(this.devices);
                return;
            }

            // Real hardware query: Name, Memory, Load, Temp, Power, Driver
            
            // Linux Support: Try common paths if default fails
            const commands = [
                'nvidia-smi --query-gpu=index,name,memory.total,utilization.gpu,temperature.gpu,power.draw,driver_version --format=csv,noheader,nounits',
                '/usr/bin/nvidia-smi --query-gpu=index,name,memory.total,utilization.gpu,temperature.gpu,power.draw,driver_version --format=csv,noheader,nounits',
                '/usr/sbin/nvidia-smi --query-gpu=index,name,memory.total,utilization.gpu,temperature.gpu,power.draw,driver_version --format=csv,noheader,nounits',
                '/usr/local/cuda/bin/nvidia-smi --query-gpu=index,name,memory.total,utilization.gpu,temperature.gpu,power.draw,driver_version --format=csv,noheader,nounits'
            ];

            const executeQuery = (cmdIndex) => {
                if (cmdIndex >= commands.length) {
                    // Final Fallback: Try `which nvidia-smi`
                    exec('which nvidia-smi', (err, stdout) => {
                         if (!err && stdout.trim()) {
                             const foundPath = stdout.trim();
                             // Try one last time with discovered path
                             exec(`${foundPath} --query-gpu=index,name,memory.total,utilization.gpu,temperature.gpu,power.draw,driver_version --format=csv,noheader,nounits`, (e, out) => {
                                 if (!e) {
                                     parseOutput(out);
                                 } else {
                                     KernelLogger.log('ERROR', 'NVIDIA-SMI found but execution failed.');
                                     resolve([]);
                                 }
                             });
                         } else {
                             KernelLogger.log('ERROR', 'NVIDIA-SMI not found in standard paths.');
                             this.devices = [];
                             resolve([]);
                         }
                    });
                     return;
                }

                exec(commands[cmdIndex], (error, stdout) => {
                    if (error) {
                        // Try next path
                        executeQuery(cmdIndex + 1);
                        return;
                    }
                    parseOutput(stdout);
                });
            };

            const parseOutput = (stdout) => {
                const lines = stdout.trim().split('\n');
                this.devices = lines.map(line => {
                    const parts = line.split(',').map(s => s.trim());
                    if (parts.length < 7) return null; 
                    
                    const [index, name, memory, load, temp, power, driver] = parts;
                    return { 
                        index: parseInt(index), 
                        name, 
                        memory: parseInt(memory), 
                        load: parseInt(load),
                        temp: parseInt(temp),
                        power: parseFloat(power) || 0,
                        driver
                    };
                }).filter(d => d !== null);
                resolve(this.devices);
            };

            executeQuery(0);
        });
    }

    getDevices() {
        return this.devices;
    }
}

export default new GpuInterface();
