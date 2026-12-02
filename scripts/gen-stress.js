// Generates a large diagram for performance testing: node scripts/gen-stress.js [classes] > big.puml
const N = +process.argv[2] || 300;
const pk = 12;
let out = '@startuml\n';
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
for (let p = 0; p < pk; p++) {
  out += `package "Module ${p}" {\n`;
  for (let i = p; i < N; i += pk) {
    out += `  class C${i} {\n    -id : long\n    -name : String\n    +run(x : int) : bool\n    +toString() : String\n  }\n`;
  }
  out += '}\n';
}
for (let i = 1; i < N; i++) {
  out += `C${rnd(i)} --> C${i}${i % 5 === 0 ? ' : uses' : ''}\n`;
  if (i % 3 === 0) out += `C${i} ..> C${rnd(N)}\n`;
}
out += '@enduml\n';
process.stdout.write(out);
