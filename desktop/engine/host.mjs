// Chrome launches this host only for the bundled extension. Native Messaging
// frames pass intact over a private per-user Unix socket to the running app.
import net from 'node:net'
import {socket,origin} from './profile.mjs'
if(process.argv[2]!==origin)process.exit(1)
const link=net.createConnection(socket)
link.on('error',()=>process.exit(1))
process.stdout.on('error',()=>process.exit(1))
process.stdin.on('end',()=>link.destroy())
link.on('close',()=>{process.stdin.destroy();process.stdout.end()})
process.stdin.pipe(link).pipe(process.stdout)
