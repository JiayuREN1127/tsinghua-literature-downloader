import SwiftUI
import UniformTypeIdentifiers

let purple = Color(red:0.36,green:0.22,blue:0.62)
let ink = Color(red:0.14,green:0.13,blue:0.21)
let grey = Color(red:0.39,green:0.39,blue:0.47)
let lineTint = Color(red:0.88,green:0.88,blue:0.91)
let wash = Color(red:0.958,green:0.952,blue:0.977)
let teal = Color(red:0.06,green:0.46,blue:0.38)
struct ActionStyle:ButtonStyle{
    var strong=false
    @Environment(\.isEnabled) var enabled
    func makeBody(configuration c:Configuration)->some View{
        c.label.font(.system(size:13,weight:.medium)).fixedSize()
            .padding(.horizontal,15).frame(height:35)
            .background(strong ? purple : Color.white,in:RoundedRectangle(cornerRadius:8))
            .overlay(RoundedRectangle(cornerRadius:8).stroke(strong ? Color.clear : lineTint))
            .foregroundStyle(strong ? Color.white : ink)
            .opacity(!enabled ? 0.44 : c.isPressed ? 0.7 : 1)
    }
}
extension View {
    func block(_ color:Color=Color.white)->some View{
        self.background(color,in:RoundedRectangle(cornerRadius:12)).overlay(RoundedRectangle(cornerRadius:12).stroke(lineTint))
    }
    func smallNote()->some View{self.font(.system(size:12)).foregroundStyle(grey)}
}
struct Desk: View {
    @ObservedObject var m:Store
    @State var dropping=false
    @State var query=""
    @State var showStop=false
    @State var showSkip=false
    @State var expanded=false
    func nav(_ id:Page,_ name:String,_ icon:String)->some View{
        Button {
            if id == .entry && m.running {m.page = .queue}
            else {m.page=id}
        } label:{
            HStack(spacing:10){
                Image(systemName:icon).font(.system(size:15)).frame(width:18)
                Text(name).font(.system(size:14,weight:m.page==id ? .semibold:.regular))
                Spacer()
                if id == .queue && !m.rows.isEmpty{
                    Text("\(m.rows.count)").font(.system(size:11).monospacedDigit()).padding(.horizontal,7).padding(.vertical,2).background(Color.white.opacity(0.8),in:Capsule())
                }
            }.padding(.horizontal,12).frame(height:39).foregroundStyle(m.page==id ? purple:ink)
                .background(m.page==id ? purple.opacity(0.10) : Color.clear,in:RoundedRectangle(cornerRadius:8)).contentShape(Rectangle())
        }.buttonStyle(.plain).disabled((id == .entry && m.running) || (id == .queue && m.rows.isEmpty))
    }
    var sidebar:some View {
        VStack(alignment:.leading,spacing:5){
            HStack(spacing:10){
                Image(nsImage:NSApp.applicationIconImage).resizable().frame(width:46,height:46)
                VStack(alignment:.leading,spacing:2){
                    Text("清华文献下载器").font(.system(size:15,weight:.semibold))
                    Text("TLD   /   Mac").font(.system(size:11,weight:.medium)).foregroundStyle(grey)
                }
            }.padding(.leading,4).padding(.bottom,26)
            nav(.entry,"新建任务","square.and.pencil")
            nav(.queue,"下载队列","tray.and.arrow.down")
            nav(.history,"历史任务","clock")
            Spacer()
            if m.running {
                VStack(alignment:.leading,spacing:6){
                    Text("已核验 \(m.verified) / \(m.rows.count)").smallNote()
                    ProgressView(value:Double(m.verified),total:Double(max(1,m.rows.count))).tint(purple)
                }.padding(.horizontal,12).padding(.bottom,12)
            }
            nav(.settings,"连接与设置","slider.horizontal.3")
            Divider().padding(.vertical,9)
            Button{if m.currentProfile {m.page = .settings}else{m.login()}} label:{
                HStack(spacing:9){
                    Circle().fill(m.connected ? teal : grey.opacity(0.5)).frame(width:8,height:8)
                    VStack(alignment:.leading,spacing:4){
                        Text(m.connecting ? "正在连接…" : m.connected ? "Chrome 已连接" : m.currentProfile ? "连接 Chrome" : "打开清华登录").font(.system(size:13,weight:.medium))
                        Text(m.currentProfile ? "当前个人资料" : "独立个人资料").smallNote()
                    }
                    Spacer()
                    Image(systemName:"arrow.up.right").foregroundStyle(grey)
                }.contentShape(Rectangle()).padding(.horizontal,11).padding(.vertical,5)
            }.buttonStyle(.plain).disabled(m.connecting || !m.isReady)
        }.padding(.horizontal,15).padding(.top,26).padding(.bottom,22).frame(width:208)
            .background(Color(red:0.965,green:0.961,blue:0.976))
    }
    func heading(_ title:String,_ help:String)->some View{
        VStack(alignment:.leading,spacing:8){
            Text(title).font(.system(size:25,weight:.bold))
            Text(help).foregroundStyle(grey).font(.system(size:13)).fixedSize(horizontal:false,vertical:true)
        }.frame(maxWidth:.infinity,alignment:.leading)
    }
    var destination:some View{
        HStack(spacing:10){
            Image(systemName:"folder").foregroundStyle(purple)
            Text("保存位置").fontWeight(.medium)
            Text((m.output as NSString).abbreviatingWithTildeInPath).lineLimit(1).truncationMode(.middle).foregroundStyle(grey).help(m.output)
            Spacer()
            Button("更改…"){m.chooseFolder()}.buttonStyle(.plain).foregroundStyle(purple).disabled(m.running)
        }.font(.system(size:13)).padding(.vertical,14).padding(.horizontal,16).block()
    }
    var entry:some View{
        VStack(alignment:.leading,spacing:20){
            heading("新建下载任务","通过清华大学图书馆查询馆藏，下载后自动核对 PDF 与题录。")
            Button {m.chooseFile()} label:{
                HStack(spacing:16){
                    Image(systemName:"doc.badge.plus").font(.system(size:22,weight:.medium)).frame(width:46,height:46).foregroundColor(purple).background(.white,in:RoundedRectangle(cornerRadius:11))
                    VStack(alignment:.leading,spacing:6){
                        Text("拖入或选择文献清单").font(.system(size:15,weight:.semibold))
                        Text("BibTeX、RIS、Excel (.xlsx)、CSV、TSV、TXT、JSON").smallNote()
                    }
                    Spacer()
                    Text("选择文件").fontWeight(.medium).foregroundStyle(purple)
                    Image(systemName:"chevron.right").font(.system(size:11,weight:.semibold)).foregroundStyle(purple)
                }.padding(.horizontal,20).frame(height:94)
                    .background(dropping ? purple.opacity(0.16) : wash,in:RoundedRectangle(cornerRadius:12))
                    .overlay(RoundedRectangle(cornerRadius:12).stroke(purple.opacity(dropping ? 1:0.4),style:StrokeStyle(lineWidth:1,dash:[5,4]))).contentShape(Rectangle())
            }.buttonStyle(.plain).disabled(!m.isReady||m.busy)
            .onDrop(of:[UTType.fileURL],isTargeted:$dropping){items in
                guard let first=items.first else{return false}
                first.loadItem(forTypeIdentifier:UTType.fileURL.identifier,options:nil){v,_ in
                    if let data=v as? Data,let url=URL(dataRepresentation:data,relativeTo:nil){
                        DispatchQueue.main.async{m.parse(url)}
                    }
                }
                return true
            }
            VStack(alignment:.leading,spacing:0){
                HStack{
                    Text("粘贴 DOI").font(.system(size:14,weight:.semibold))
                    Spacer()
                    if !m.text.isEmpty{Button("清空"){m.text=""}.buttonStyle(.plain).foregroundStyle(grey)}
                    Button{m.text=NSPasteboard.general.string(forType:.string) ?? m.text}label:{Label("从剪贴板粘贴",systemImage:"doc.on.clipboard")}.buttonStyle(.plain).foregroundStyle(purple)
                }.padding(.horizontal,16).frame(height:45)
                Divider()
                ZStack(alignment:.topLeading){
                    TextEditor(text:$m.text).scrollContentBackground(.hidden).font(.system(size:14,design:.monospaced)).padding(12)
                    if m.text.isEmpty{
                        Text(verbatim:"每行一个 DOI，也可以直接粘贴 DOI 链接\n\n10.1177/0018726715596802\nhttps://doi.org/10.1038/s41586-021-03819-2")
                         .font(.system(size:13)).lineSpacing(5).foregroundStyle(grey.opacity(0.73)).padding(.horizontal,17).padding(.vertical,12).allowsHitTesting(false)
                    }
                }.frame(minHeight:120)
            }.block()
            destination
            HStack(spacing:10){
                Image(systemName:"info.circle").foregroundStyle(grey)
                Text("先预览并去重，确认下载后才会查询文献。").smallNote()
                Spacer()
                if m.busy{ProgressView().controlSize(.small)}
                Button {m.parse()}label:{Label("预览清单",systemImage:"arrow.right")}.buttonStyle(ActionStyle(strong:true)).disabled(!m.isReady||m.busy||m.text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
            }
        }
    }
    var history:some View{
        VStack(alignment:.leading,spacing:22){
            heading("历史任务","仅在本机保留最近 40 个任务的记录。打开任务可以查看核验结果和重试未完成的文献。")
            if m.history.isEmpty{
                Spacer()
                VStack(spacing:12){
                    Image(systemName:"clock.arrow.circlepath").font(.system(size:32)).foregroundStyle(purple)
                    Text("暂无已完成的任务").font(.headline)
                    Button("新建任务"){m.page = .entry}.buttonStyle(ActionStyle()).disabled(m.running)
                }.frame(maxWidth:.infinity)
                Spacer()
            }else{
                ScrollView {
                    LazyVStack(spacing:12){
                        ForEach(m.history){x in
                            HStack(spacing:15){
                                Image(systemName:"folder").font(.title2).foregroundStyle(purple)
                                VStack(alignment:.leading,spacing:5){
                                    Text(x.date).font(.headline)
                                    Text("共 \(x.count) 篇，已核验 \(x.success) 篇").smallNote()
                                }
                                Spacer()
                                Button("文件夹"){m.openFolder(x.folder)}.buttonStyle(ActionStyle())
                                Button("查看任务"){m.send(["command":"load","folder":x.folder])}.buttonStyle(ActionStyle()).disabled(m.running)
                            }.padding(17).block()
                        }
                    }.padding(1)
                }
            }
        }
    }
    var settings:some View{
        ScrollView{
            VStack(alignment:.leading,spacing:18){
                heading("连接与设置","当前 Chrome 模式沿用你选择的个人资料。学校登录和出版商验证仍需本人完成。")
                VStack(alignment:.leading,spacing:12){
                    Picker("使用的浏览器",selection:Binding(get:{m.currentProfile},set:{m.chooseProfile($0)})){
                        Text("当前 Chrome").tag(true)
                        Text("独立 Chrome").tag(false)
                    }.pickerStyle(.segmented).labelsHidden().disabled(m.running || !m.isReady)
                    if m.currentProfile{
                        if m.paired{
                            HStack{
                                Label("已连接当前 Chrome 个人资料",systemImage:"checkmark.circle.fill").foregroundStyle(teal)
                                Spacer()
                                Button("断开连接"){m.send(["command":"disconnect"])}.buttonStyle(ActionStyle()).disabled(m.running)
                            }
                            Text("如需自动保存 Wiley 和 ScienceDirect，请在文献窗口中点「启用自动下载」。切换个人资料前请先断开连接。").smallNote()
                        }else{
                            Text(m.prepared ? "请在要使用的 Chrome 个人资料里点击「清华文献下载器 · Mac 助手」。" : "首次使用，请先准备本机组件和扩展文件夹。").font(.headline).fixedSize(horizontal:false,vertical:true)
                            Text("首次安装时，打开 chrome://extensions，启用开发者模式，点「加载已解压的扩展程序」，选择访达中标出的文件夹。以后每次打开 Mac 应用，点击 Chrome 工具栏里的扩展即可连接。").fixedSize(horizontal:false,vertical:true).textSelection(.enabled)
                            Button(m.prepared ? "显示扩展文件夹" : "准备 Chrome 扩展"){m.prepareExtension()}.buttonStyle(ActionStyle(strong:true)).disabled(!m.isReady || m.running)
                        }
                    }else{
                        Text("使用单独保存的浏览器资料，需单独登录。不会自动改用其他个人资料。").smallNote()
                    }
                }.padding(18).block()
                VStack(alignment:.leading,spacing:12){
                    Label("清华馆藏访问",systemImage:"building.columns").font(.headline)
                    Text("可打开水木学术搜索检查登录状态。校外访问可先登录 WebVPN。").fixedSize(horizontal:false,vertical:true)
                    HStack{
                        Button("打开水木学术搜索"){m.login()}.buttonStyle(ActionStyle(strong:true))
                        Button("打开 WebVPN"){m.login("vpn")}.buttonStyle(ActionStyle())
                    }.disabled(!m.isReady || m.connecting || m.needsChrome)
                    if !m.currentProfile{
                        Divider()
                        Text("如果 Chrome 打开 PDF 预览而没有下载，请将独立窗口的 PDF 偏好设为「下载 PDF 文件」。").fixedSize(horizontal:false,vertical:true)
                        Button("打开 PDF 设置"){m.login("settings")}.buttonStyle(ActionStyle()).disabled(m.connecting)
                    }
                }.padding(18).block()
                destination
                HStack{
                    Text("同时处理的文献数")
                    Spacer()
                    Stepper("\(m.parallel) 篇",value:$m.parallel,in:1...10).onChange(of:m.parallel){_,v in UserDefaults.standard.set(v,forKey:"parallelism")}
                }.padding(18).block().disabled(m.running)
                Text("仅在下载时向清华馆藏及相关平台请求文献。题名缺失时会将 DOI 发给 Crossref。PDF 核验在本机进行。请只下载机构授权范围内的文献。").smallNote().fixedSize(horizontal:false,vertical:true)
                Text("TLD for Mac  0.2.0     ·     下载引擎  v5.1.0").smallNote()
            }.padding(1)
        }
    }
    var body:some View{
        HStack(spacing:0){
            sidebar
            Divider()
            Group{
                switch m.page{
                case .entry:entry
                case .history:history
                case .settings:settings
                case .queue:queue
                }
            }.padding(.horizontal,32).padding(.top,25).padding(.bottom,27)
              .frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.topLeading).background(.white)
        }.frame(minWidth:920,minHeight:625).background(.white).foregroundStyle(ink).tint(purple).environment(\.colorScheme,.light)
         .disabled(m.importing)
         .overlay{if m.importing{ProgressView("正在核验 PDF…").padding(24).background(.regularMaterial,in:RoundedRectangle(cornerRadius:12))}}
         .alert("请检查任务",isPresented:Binding(get:{!m.error.isEmpty},set:{if !$0 {m.error=""}})){Button("好"){m.error=""}}message:{Text(m.error)}
         .sheet(item:$m.editing){paper in PaperEditor(m:m,paper:paper)}
         .onChange(of:m.folder){_,_ in query=""}
    }
}
