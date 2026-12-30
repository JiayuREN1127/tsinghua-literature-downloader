import SwiftUI
import UniformTypeIdentifiers

struct Paper: Codable, Identifiable {
    var id:String
    var title:String
    var doi:String
    var status:String
    var author:String?
    var year:Int?
    var journal:String?
    var pii:String?
    var source_database:String?
    var failure_reason:String?
    var path:String?
    var pages:Int?
    var retryable:Bool {status=="unresolved" || status=="missing_doi"}
    var label:String {
        switch status {
        case "pending": return doi.isEmpty ? "缺少 DOI" : title.isEmpty ? "待补题名" : "待下载"
        case "metadata":return "查询题名"
        case "resolving":return "查询馆藏"
        case "opening":return "检查权限"
        case "checking":return "核验中"
        case "downloading":return "下载中"
        case "success":return "已核验"
        case "review_required":return "待核验"
        case "missing_doi":return "缺少 DOI"
        default:return ["awaiting_user","institution_login","publisher_verification","publisher_login"].contains(failure_reason ?? "") ? "需验证" : "未完成"
        }
    }
    var reason:String {
        guard let code=failure_reason else {return ""}
        return [
            "metadata_missing":"未获取到题名，可手动补充", "no_supported_holding":"未找到支持的馆藏入口",
            "awaiting_user":"需要在 Chrome 中完成验证", "provider_cooldown":"该平台本轮已暂停",
            "cancelled":"已停止", "chrome_closed":"Chrome 连接已断开", "not_owned":"标签页已关闭或移出窗口", "no_access":"未确认访问权限",
            "insufficient_identity":"请人工核对 PDF", "doi_conflict":"DOI 冲突，已隔离", "invalid_pdf":"PDF 无效",
            "inline_pdf":"请将专用 Chrome 的 PDF 设置改为下载", "paper_timeout":"处理超时",
            "page_timeout":"页面加载超时", "transfer_timeout":"传输超时", "article_mismatch":"文章不匹配",
            "strategy_target_not_found":"没有找到下载入口", "wrong_provider":"馆藏跳转到非预期平台",
            "institution_login":"需要完成机构登录", "publisher_verification":"需要完成出版商验证",
            "publisher_login":"需要在出版商网站确认机构权限",
            "manual_check":"请在原页检查文章与访问权限", "manual_pdf":"检查出版商验证或下载目录，必要时导入 PDF", "verification_closed":"验证页已关闭"
        ][code] ?? code
    }
}
struct Recent: Codable, Identifiable {
    let folder:String
    let stamp:Double
    let count:Int
    let success:Int
    var id:String {folder}
    var date:String {Date(timeIntervalSince1970:stamp/1000).formatted(date:.abbreviated,time:.shortened)}
}
enum Page {case entry, queue, history, settings}
class Store:ObservableObject {
    @Published var page:Page = .entry
    @Published var text=""
    @Published var rows:[Paper]=[]
    @Published var history:[Recent]=[]
    @Published var output=UserDefaults.standard.string(forKey:"destination") ?? FileManager.default.urls(for:.downloadsDirectory,in:.userDomainMask).first!.path
    @Published var folder=""
    @Published var connected=false
    @Published var currentProfile=true
    @Published var paired=false
    @Published var prepared=false
    var needsChrome:Bool {currentProfile && !paired}
    func chooseProfile(_ current:Bool){
        guard !running else{return}
        currentProfile=current;attention="";gates=[];connected=current && paired
        send(["command":"mode","profile":current])
    }
    func prepareExtension(){
        if !running {send(["command":"register"])}
    }
    @Published var isReady=false
    @Published var running=false
    @Published var stopping=false
    @Published var busy=false
    @Published var connecting=false
    @Published var notice=""
    @Published var attention=""
    @Published var gates:Set<String>=[]
    @Published var importing=false
    @Published var error=""
    @Published var filter=0
    @Published var editing:Paper?
    @Published var parallel=UserDefaults.standard.integer(forKey:"parallelism") == 0 ? 4 : UserDefaults.standard.integer(forKey:"parallelism")
    var engine:Process?
    private var input:Pipe?
    private let processQueue=DispatchQueue(label:"tld.engine.in")
    var verified:Int {rows.filter{$0.status=="success"}.count}
    var pending:Int {rows.filter{$0.retryable}.count}
    var review:Int {rows.filter{$0.status=="review_required"}.count}
    var complete:Bool {!folder.isEmpty && !running}
    func launch(){
        let process=Process(),i=Pipe(),o=Pipe()
        let base=Bundle.main.bundleURL.appendingPathComponent("Contents")
        process.executableURL=base.appendingPathComponent("Helpers/node")
        process.arguments=[base.appendingPathComponent("Resources/Engine/worker.mjs").path]
        process.environment=["HOME":NSHomeDirectory(),"PATH":"/usr/bin:/bin:/usr/sbin:/sbin","TMPDIR":NSTemporaryDirectory(),"LANG":"en_US.UTF-8"]
        process.standardInput=i;process.standardOutput=o;process.standardError=FileHandle.nullDevice
        process.terminationHandler={ [weak self] p in
            DispatchQueue.main.async { [weak self] in
                guard let s=self,s.engine === p else{return}
                s.running=false;s.isReady=false;s.importing=false;s.connected=false;s.busy=false;s.connecting=false
                s.error="下载引擎已退出，请重新打开应用。已保存的文件不会被覆盖。"
            }
        }
        do {try process.run()}catch{self.error="启动失败，请确认应用完整并重新打开。";return}
        self.engine=process;self.input=i
        DispatchQueue.global(qos:.userInitiated).async { [weak self] in
            var buffer=Data()
            while true {
                let chunk=o.fileHandleForReading.availableData
                if chunk.isEmpty {break}
                buffer.append(chunk)
                while let idx=buffer.firstIndex(of:10){
                    let line=Data(buffer[..<idx])
                    buffer.removeSubrange(...idx)
                    DispatchQueue.main.async { [weak self] in self?.receive(line) }
                }
            }
        }
    }
    func shutdown(){
        let handle=input?.fileHandleForWriting
        engine=nil
        try? handle?.close()
    }
    func send(_ obj:[String:Any]){
        guard let input, engine?.isRunning==true, var data=try? JSONSerialization.data(withJSONObject:obj) else {error="无法连接下载引擎。";running=false;busy=false;return}
        data.append(10)
        let payload=data
        processQueue.async {try? input.fileHandleForWriting.write(contentsOf:payload)}
    }
    func json<T:Encodable>(_ val:T)->Any? {
        guard let d=try? JSONEncoder().encode(val) else{return nil}
        return try? JSONSerialization.jsonObject(with:d)
    }
    func receive(_ data:Data){
        guard let o=try? JSONSerialization.jsonObject(with:data) as? [String:Any],let type=o["type"] as? String else{return}
        func read<T:Decodable>(_ key:String,_ t:T.Type)->T?{
            guard let v=o[key],let d=try? JSONSerialization.data(withJSONObject:v) else{return nil}
            return try? JSONDecoder().decode(T.self,from:d)
        }
        if let list=o["gates"] as? [String]{gates=Set(list)}
        if type=="error" || type=="loaded"{importing=false}
        if let h=read("history",[Recent].self){history=h}
        switch type {
        case "ready": isReady=true;prepared=o["installed"] as? Bool ?? false
        case "registered":
            prepared=true
            if let path=o["folder"] as? String {NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath:path)])}
        case "profile":
            paired=o["connected"] as? Bool ?? false
            if currentProfile{connected=paired;connecting=false;if !paired{gates=[];attention=""}}
        case "browser":
            connected=currentProfile ? paired : (o["connected"] as? Bool ?? false)
            connecting=false;if !connected{gates=[];attention=""}
        case "parsed","loaded","begin","done":
            busy=false
            if let list=read("papers",[Paper].self){
                rows=list;folder=o["folder"] as? String ?? ""
                if type != "done"{page = .queue; filter=0}
                if type=="parsed" || type=="loaded"{
                    attention=""
                    let dup=o["duplicates"] as? Int ?? 0
                    notice=dup>0 ? "已合并 \(dup) 条重复 DOI" : ""
                }
            }else {error="无法读取文献数据。"}
            if type=="done"{running=false;stopping=false;if pending==0{attention=""}}
        case "row":
            if let row=read("paper",Paper.self),let i=rows.firstIndex(where:{$0.id==row.id}){rows[i]=row}
        case "progress":
            if let i=rows.firstIndex(where:{$0.id==o["id"] as? String}){
                rows[i].source_database=o["db"] as? String
                rows[i].status=o["status"] as? String ?? "pending"
            }
        case "attention":
            attention=(o["reason"] as? String)=="inline_pdf" ? "请在专用 Chrome 的 PDF 设置中选择「下载 PDF 文件」，然后重试。" : "请在下载窗口中完成验证并保留标签页。任务结束后可继续。"
        case "error":
            if o["command"] as? String == "run"{running=false;stopping=false}
            busy=false;connecting=false;error=o["message"] as? String ?? "操作失败。"
        default:break
        }
    }
    func parse(_ file:URL?=nil){
        guard !running && !busy else{return}
        busy=true
        if let file {send(["command":"parse","file":file.path])}
        else{send(["command":"parse","text":text])}
    }
    func chooseFile(){
        let p=NSOpenPanel()
        p.allowedContentTypes=["json","txt","csv","tsv","bib","ris","xlsx"].compactMap{UTType(filenameExtension:$0)}
        p.prompt="导入清单"
        if p.runModal() == .OK,let url=p.url{parse(url)}
    }
    func chooseFolder(){
        let p=NSOpenPanel()
        p.canChooseDirectories=true;p.canChooseFiles=false;p.canCreateDirectories=true;p.prompt="选择文件夹"
        p.directoryURL=URL(fileURLWithPath:output)
        if p.runModal() == .OK,let url=p.url{output=url.path;UserDefaults.standard.set(output,forKey:"destination")}
    }
    func login(_ action:String="login"){
        if needsChrome {page = .settings;return}
        connecting=true;send(["command":action])
        DispatchQueue.main.asyncAfter(deadline:.now()+15){[weak self] in self?.connecting=false}
    }
    func openArticle(_ row:Paper){
        var c=URLComponents()
        c.scheme="https";c.host="doi.org";c.path="/"+row.doi
        guard row.doi.hasPrefix("10."),let url=c.url,NSWorkspace.shared.open(url) else{error="无法在默认浏览器中打开 DOI。";return}
    }
    func importPDF(_ row:Paper){
        guard !busy && complete && isReady else{return}
        let p=NSOpenPanel()
        p.allowedContentTypes=[.pdf];p.prompt="核验并导入"
        p.message="核对《"+row.title+"》。核验通过后，将本轮未完成项另存为新任务，原文件和原记录不变。"
        guard p.runModal() == .OK,let url=p.url else{return}
        importing=true;busy=true
        send(["command":"importPDF","id":row.id,"folder":folder,"file":url.path])
    }
    func run(){
        if needsChrome {page = .settings;return}
        guard !running,let papers=json(rows) else{return}
        running=true;attention="";notice="";filter=0
        send(["command":"run","papers":papers,"output":output,"parallel":parallel])
    }
    func retry(){
        let items=rows.filter{$0.retryable}
        guard !running && !items.isEmpty,let array=json(items),let d=try? JSONSerialization.data(withJSONObject:array) else{return}
        busy=true;send(["command":"parse","text":String(decoding:d,as:UTF8.self)])
    }
    func openFolder(_ name:String?=nil){
        let url=URL(fileURLWithPath:name ?? folder)
        if FileManager.default.fileExists(atPath:url.path){NSWorkspace.shared.open(url)}
        else {error="此文件夹已移动或删除。"}
    }
    func reveal(_ row:Paper){
        guard let file=row.path, !file.contains("/"),file.lowercased().hasSuffix(".pdf") else{return}
        let url=URL(fileURLWithPath:folder).appendingPathComponent(file)
        if FileManager.default.fileExists(atPath:url.path){NSWorkspace.shared.activateFileViewerSelecting([url])}
        else {error="文件已移动或删除。"}
    }
}
