import AppKit
import SwiftUI

@main
final class Desktop:NSObject,NSApplicationDelegate {
    var window:NSWindow!
    let model=Store()
    static func main(){
        let app=NSApplication.shared
        let delegate=Desktop()
        app.delegate=delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate){app.run()}
    }
    func applicationDidFinishLaunching(_ note:Notification){
        let app=NSApplication.shared
        app.appearance=NSAppearance(named:.aqua)
        let menu=NSMenu()
        let base=menu.addItem(withTitle:"TLD",action:nil,keyEquivalent:"")
        let actions=NSMenu()
        actions.addItem(withTitle:"关于清华文献下载器",action:#selector(NSApplication.orderFrontStandardAboutPanel(_:)),keyEquivalent:"")
        actions.addItem(.separator())
        actions.addItem(withTitle:"隐藏清华文献下载器",action:#selector(NSApplication.hide(_:)),keyEquivalent:"h")
        actions.addItem(withTitle:"退出清华文献下载器",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        base.submenu=actions
        let edit=menu.addItem(withTitle:"编辑",action:nil,keyEquivalent:"")
        let edits=NSMenu(title:"编辑")
        for (name,action,key) in [("撤销","undo:","z"),("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")]{
            edits.addItem(withTitle:name,action:Selector(action),keyEquivalent:key)
        }
        edit.submenu=edits
        app.mainMenu=menu
        let content=NSHostingView(rootView:Desk(m:model))
        window=NSWindow(contentRect:NSRect(x:0,y:0,width:1030,height:683),styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        window.title="清华文献下载器"
        window.contentView=content
        window.setContentSize(.init(width:1030,height:683))
        window.contentMinSize=NSSize(width:920,height:625)
        window.isReleasedWhenClosed=false
        window.center()
        #if PREVIEW
        if let out=ProcessInfo.processInfo.environment["TLD_PREVIEW"] {
            model.isReady=true
            for i in 0...4 {
                if i>0{
                    model.rows=[Paper(id:"P001",title:"Organization Design and Knowledge Sharing in Teams",doi:"10.1234/teams",status:"pending"),Paper(id:"P002",title:"",doi:"10.1234/example",status:"pending"),Paper(id:"P003",title:"An example without an identifier",doi:"",status:"missing_doi")]
                    model.page = i==1 ? .queue : i==2 ? .settings : i==3 ? .history : .queue
                    if i==4 {model.folder="/tmp";model.rows[0].status="success";model.rows[1].status="unresolved"}
                }
                RunLoop.main.run(until:Date().addingTimeInterval(0.12))
                content.layoutSubtreeIfNeeded()
                let bounds=content.bounds
                let bitmap=content.bitmapImageRepForCachingDisplay(in:bounds)!
                content.cacheDisplay(in:bounds,to:bitmap)
                try! bitmap.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:out+"/\(i).png"))
            }
            exit(0)
        }
        #endif
        window.makeKeyAndOrderFront(nil)
        app.activate(ignoringOtherApps:true)
        model.launch()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool{true}
    func applicationShouldTerminate(_ sender:NSApplication)->NSApplication.TerminateReply{
        guard model.running else{return .terminateNow}
        let alert=NSAlert()
        alert.messageText="任务仍在运行"
        alert.informativeText="退出会中断任务。可先在下载队列中停止任务，以保存重试清单。"
        alert.addButton(withTitle:"继续运行");alert.addButton(withTitle:"退出")
        return alert.runModal() == .alertSecondButtonReturn ? .terminateNow : .terminateCancel
    }
    func applicationWillTerminate(_ notification:Notification){model.shutdown()}
}
