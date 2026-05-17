const filePath = 'settings.json';
const fileSystem = require('fs');
const data = fileSystem.readFile(filePath);
const err = fileSystem.writeFile(filePath, data);
