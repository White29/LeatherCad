const fs = require('node:fs');
const path = require('node:path');

const source = path.join(__dirname, '..', 'LeatherCAD-app.ico');
const destination = path.join(__dirname, 'public', 'LeatherCad.ico');
fs.mkdirSync(path.dirname(destination), {recursive: true});
fs.copyFileSync(source, destination);
