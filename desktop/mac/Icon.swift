import AppKit

let folder=URL(fileURLWithPath:CommandLine.arguments[1])
func color(_ n:UInt32)->NSColor {
    NSColor(srgbRed:CGFloat((n>>16)&255)/255, green:CGFloat((n>>8)&255)/255, blue:CGFloat(n&255)/255,alpha:1)
}
func makeIcon(_ px:Int, _ name:String) throws {
    let bitmap=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:px,pixelsHigh:px,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
    let ctx=NSGraphicsContext(bitmapImageRep:bitmap)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current=ctx
    let g=ctx.cgContext
    g.scaleBy(x:CGFloat(px)/1024,y:CGFloat(px)/1024)
    let bg=NSBezierPath(roundedRect:NSRect(x:96,y:96,width:832,height:832),xRadius:188,yRadius:188)
    g.saveGState()
    g.setShadow(offset:CGSize(width:0,height:-12),blur:20,color:NSColor.black.withAlphaComponent(0.23).cgColor)
    color(0x472784).setFill();bg.fill()
    g.restoreGState()
    NSGradient(starting:color(0x7854BC),ending:color(0x472585))!.draw(in:bg,angle:-74)
    for flip in [false,true] {
        g.saveGState()
        if flip {g.translateBy(x:1024,y:0);g.scaleBy(x:-1,y:1)}
        let page=NSBezierPath()
        page.move(to:NSPoint(x:218,y:661))
        page.curve(to:NSPoint(x:488,y:570),controlPoint1:NSPoint(x:328,y:662),controlPoint2:NSPoint(x:405,y:636))
        page.line(to:NSPoint(x:488,y:285))
        page.curve(to:NSPoint(x:218,y:368),controlPoint1:NSPoint(x:402,y:350),controlPoint2:NSPoint(x:314,y:368))
        page.close()
        (flip ? color(0xDDD3F8) : NSColor.white).setFill();page.fill()
        let edge=NSBezierPath()
        edge.move(to:NSPoint(x:208,y:312))
        edge.curve(to:NSPoint(x:488,y:230),controlPoint1:NSPoint(x:321,y:313),controlPoint2:NSPoint(x:410,y:281))
        edge.lineCapStyle = .round;edge.lineWidth=26
        color(0xC8B4EF).setStroke();edge.stroke()
        g.restoreGState()
    }
    let arrow=NSBezierPath()
    arrow.move(to:NSPoint(x:512,y:787));arrow.line(to:NSPoint(x:512,y:538))
    arrow.move(to:NSPoint(x:401,y:643));arrow.line(to:NSPoint(x:512,y:532));arrow.line(to:NSPoint(x:623,y:643))
    arrow.lineCapStyle = .round;arrow.lineJoinStyle = .round
    arrow.lineWidth=109;color(0x5D399C).setStroke();arrow.stroke()
    arrow.lineWidth=53;color(0xABEFDE).setStroke();arrow.stroke()
    NSGraphicsContext.restoreGraphicsState()
    try bitmap.representation(using:.png,properties:[:])!.write(to:folder.appendingPathComponent(name+".png"))
}
for n in [16,32,128,256,512] {
    try makeIcon(n,"icon_\(n)x\(n)")
    try makeIcon(n*2,"icon_\(n)x\(n)@2x")
}
