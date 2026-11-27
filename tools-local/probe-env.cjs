console.log('versions', JSON.stringify(process.versions.electron), 'runAsNode', JSON.stringify(process.env.ELECTRON_RUN_AS_NODE), 'resourcesPath', process.resourcesPath);
console.log('execPath', process.execPath);
process.exit(0);
