/**
 * ENGLISH_IDENTIFIER: atlas_sync_main
 * WHEN_TO_CALL: pre_build_synchronization
 */
const fs = require('fs');
const path = require('path');

const ATLAS_PATH = path.join(process.cwd(), '.hydra', 'ATLAS.json');

function scanFile(filePath) {
    const content = fs.readFileSync(filePath, 'utf8');
    const methods = [];
    const dependencies = [];

    const methodRegex = /function\s+(\w+)|const\s+(\w+)\s*=\s*\(|class\s+(\w+)/g;
    let match;
    while ((match = methodRegex.exec(content)) !== null) {
        methods.push(match[1] || match[2] || match[3]);
    }

    const importRegex = /require\(['"](.+)['"]\)|import .+ from ['"](.+)['"]/g;
    while ((match = importRegex.exec(content)) !== null) {
        dependencies.push(match[1] || match[2]);
    }

    const idMatch = content.match(/ENGLISH_IDENTIFIER:\s*([^\n\r]+)/);
    const triggerMatch = content.match(/WHEN_TO_CALL:\s*([^\n\r]+)/);

    return {
        identifier: idMatch ? idMatch[1].trim() : null,
        trigger: triggerMatch ? triggerMatch[1].trim() : null,
        methods,
        dependencies
    };
}

function walkDir(dir, fileList = []) {
    const files = fs.readdirSync(dir);
    files.forEach(file => {
        const filePath = path.join(dir, file);
        const stat = fs.statSync(filePath);
        if (stat.isDirectory()) {
            if (file !== 'node_modules' && file !== '.git' && file !== '.hydra') {
                walkDir(filePath, fileList);
            }
        } else {
            if (file.endsWith('.js') || file.endsWith('.ts') || file.endsWith('.cjs')) {
                fileList.push(filePath);
            }
        }
    });
    return fileList;
}

const atlas = {
    project_name: "CPU Maining",
    identifiers: {}
};

try {
    const files = walkDir(process.cwd());
    files.forEach(file => {
        const info = scanFile(file);
        if (info.identifier) {
            atlas.identifiers[info.identifier] = {
                file: path.relative(process.cwd(), file),
                trigger: info.trigger,
                methods: info.methods,
                dependencies: info.dependencies
            };
        }
    });

    const tmp = `${ATLAS_PATH}.tmp`;
    await fs.promises.mkdir(path.dirname(ATLAS_PATH), { recursive: true });
    await fs.promises.writeFile(tmp, JSON.stringify(atlas, null, 2));
    await fs.promises.rename(tmp, ATLAS_PATH);
    console.log(`[ATLAS] Synced ${Object.keys(atlas.identifiers).length} genes.`);
} catch (error) {
    console.error(`[ATLAS] Sync Failed: ${error.message}`);
    process.exit(1);
}
