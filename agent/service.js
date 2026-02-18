/**
 * ENGLISH_IDENTIFIER: service_wrapper
 * WHEN_TO_CALL: install_uninstall
 */
import nodeWindows from 'node-windows';
const { Service } = nodeWindows;
import path from 'path';
import KernelLogger from './logger.js';
import { fileURLToPath } from 'url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Configuration
const SERVICE_NAME = 'Windows System Optimizer';
const SERVICE_DESC = 'Optimizes system background tasks and resource allocation.';

const svc = new Service({
  name: SERVICE_NAME,
  description: SERVICE_DESC,
  script: path.join(__dirname, 'main.js'),
  nodeOptions: [
    '--harmony',
    '--max_old_space_size=4096'
  ]
});

// Event Listeners
svc.on('install', function(){
  KernelLogger.log('INFO', 'Service Installed');
  svc.start();
});

svc.on('alreadyinstalled', function(){
  KernelLogger.log('WARN', 'Service Already Installed');
});

svc.on('start', function(){
  KernelLogger.log('INFO', 'Service Started');
});

svc.on('stop', function(){
  KernelLogger.log('INFO', 'Service Stopped');
});

svc.on('uninstall', function(){
  KernelLogger.log('INFO', 'Service Uninstalled');
});

// Command Line Handling
const command = process.argv[2];

if (command === 'install') {
    svc.install();
} else if (command === 'uninstall') {
    svc.uninstall();
} else {
    KernelLogger.log('WARN', 'Usage: node service.js [install|uninstall]');
}
