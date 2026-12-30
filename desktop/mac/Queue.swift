import SwiftUI

extension Desk {
    func paperRow(_ row:Paper)->some View{
        let color:Color = row.status=="success" ? teal : (row.retryable||row.status=="review_required") ? Color(red:0.67,green:0.37,blue:0.03):purple
        return HStack(spacing:12){
            Text(row.id).font(.system(size:11,design:.monospaced)).foregroundStyle(grey).frame(width:40,alignment:.leading)
            VStack(alignment:.leading,spacing:5){
                Text(row.title.isEmpty ? row.doi : row.title).font(.system(size:13,weight:.medium)).lineLimit(2)
                    .help(row.title.isEmpty ? row.doi : row.title)
                let description=[row.source_database,row.doi.isEmpty || row.title.isEmpty ? nil : row.doi,row.reason.isEmpty ? nil : row.reason].compactMap{$0}.filter{!$0.isEmpty}.joined(separator:"   ·   ")
                Text(description.isEmpty ? (row.doi.isEmpty ? "请补充 DOI" : "下载时自动补充题名") : description).lineLimit(1).truncationMode(.middle).smallNote().help(description)
            }.frame(maxWidth:.infinity,alignment:.leading).textSelection(.enabled)
            Text(row.label).font(.system(size:11,weight:.medium)).foregroundStyle(color).padding(.vertical,5).padding(.horizontal,9).background(color.opacity(0.08),in:Capsule())
            if !m.running && !m.complete {
                Button{m.editing=row}label:{Image(systemName:"pencil").frame(width:20)}.buttonStyle(.plain).foregroundStyle(grey).help("编辑题名与 DOI")
                Button{m.rows.removeAll{$0.id==row.id};if m.rows.isEmpty{m.page = .entry}}label:{Image(systemName:"xmark").frame(width:16)}.buttonStyle(.plain).foregroundStyle(grey).help("从本次清单移除")
            }else if row.status=="success" || row.status=="review_required" {
                Button{m.reveal(row)}label:{Image(systemName:"magnifyingglass").frame(width:24)}.buttonStyle(.plain).foregroundStyle(purple).help("在访达中显示")
            }else if m.complete && row.retryable && !row.doi.isEmpty {
                HStack(spacing:10){
                    if m.gates.contains(row.doi.lowercased()){
                        Button("验证页"){m.send(["command":"focus","doi":row.doi])}.help("回到这篇文章的 Chrome 原页")
                    }
                    if m.currentProfile && m.paired && m.gates.contains(row.doi.lowercased()) && !row.title.isEmpty {
                        Button("打开 PDF"){m.send(["command":"openPaper","doi":row.doi,"title":row.title])}.help("在同一 Chrome 文献窗口打开原文提供的 PDF 链接")
                    } else {
                        Button("浏览器打开"){m.openArticle(row)}.help("在默认浏览器中打开 DOI")
                    }
                    if !row.title.isEmpty {Button("导入 PDF"){m.importPDF(row)}.help("核对本机 PDF 并另存结果")}
                }.font(.system(size:12)).foregroundStyle(purple).buttonStyle(.plain)
            }else{Color.clear.frame(width:24,height:10)}
        }.padding(.vertical,13).padding(.horizontal,14)
    }
    var matches:[Paper]{
        m.rows.filter{p in
            (m.filter==0 || m.filter==1 && p.retryable || m.filter==2 && p.status=="review_required") &&
            (query.isEmpty || (p.doi+p.title+p.id).localizedCaseInsensitiveContains(query))
        }
    }
    var queue:some View{
        let count=m.rows.count
        let skip=m.rows.filter{$0.doi.isEmpty}.count
        let ready=m.rows.contains{!$0.doi.isEmpty}
        let result=m.complete || m.running
        return VStack(alignment:.leading,spacing:15){
            heading(m.running ? "正在下载" : m.complete ? "任务结果" : "预览清单",
              result ? "共 \(count) 篇    ·    已核验 \(m.verified)    ·    待核验 \(m.review)    ·    未完成 \(m.pending)" :
                ["共 \(count) 篇",m.notice,skip>0 ? "\(skip) 篇缺少 DOI，点击铅笔补充" : "可编辑题名和 DOI"].filter{!$0.isEmpty}.joined(separator:"    ·    "))
            if m.running{ ProgressView(value:Double(m.verified+m.review+m.pending),total:Double(max(1,count))) }
            if m.complete && m.rows.contains(where:{$0.retryable && ($0.failure_reason=="publisher_verification" || $0.failure_reason=="manual_pdf" || m.gates.contains($0.doi.lowercased()))}){
                Text(m.currentProfile && !m.gates.isEmpty ? "在「验证页」完成验证，保留原页再重试。若需手动下载，点「打开 PDF」，在同一 Chrome 窗口保存文件后选择「导入 PDF」。" : "遇到验证时，请保留原页并在完成验证后重试。也可用「浏览器打开」下载后选择「导入 PDF」。").font(.system(size:12)).fixedSize(horizontal:false,vertical:true).padding(10).block(wash)
            }else if !m.attention.isEmpty{
                HStack{
                    Text(m.attention).font(.system(size:12)).fixedSize(horizontal:false,vertical:true)
                    Spacer()
                    Button("前往验证"){m.login("focus")}.buttonStyle(ActionStyle())
                }.padding(10).block(wash)
            }
            HStack(spacing:10){
                HStack(spacing:5){
                    Image(systemName:"magnifyingglass").foregroundStyle(grey)
                    TextField("筛选题名或 DOI",text:$query).textFieldStyle(.plain)
                    if !query.isEmpty {Button{query=""}label:{Image(systemName:"xmark.circle.fill")}.buttonStyle(.plain).foregroundStyle(grey)}
                }.padding(.horizontal,10).frame(height:32).block()
                if result{
                    Picker("",selection:$m.filter){Text("全部").tag(0);Text("未完成").tag(1);Text("待核验").tag(2)}.pickerStyle(.segmented).labelsHidden().frame(width:215)
                }
            }
            ScrollView {
                LazyVStack(spacing:0){
                    if matches.isEmpty{ Text("没有匹配的条目").smallNote().padding(30)}
                    ForEach(matches){r in paperRow(r);Divider().padding(.leading,16)}
                }
            }.frame(maxWidth:.infinity,maxHeight:.infinity).block()
            if !result{
                destination
                if m.rows.contains(where:{$0.title.isEmpty}) {Text("开始后，缺少题名的 DOI 会发送至 Crossref 查询。请确认所选浏览器的清华登录状态。").smallNote().fixedSize(horizontal:false,vertical:true)}
            }
            HStack{
                if m.running {
                    Button("打开文件夹"){m.openFolder()}.buttonStyle(ActionStyle()).disabled(m.folder.isEmpty)
                    Spacer()
                    Button(m.stopping ? "正在停止…" : "停止任务"){showStop=true}.buttonStyle(ActionStyle()).disabled(m.stopping)
                } else if m.complete{
                    Button("新建任务"){m.text="";m.page = .entry}.buttonStyle(ActionStyle())
                    Spacer()
                    if m.pending>0 {Button("重试未完成项 (\(m.pending))"){m.retry()}.buttonStyle(ActionStyle())}
                    Button("打开结果文件夹"){m.openFolder()}.buttonStyle(ActionStyle(strong:true))
                } else {
                    Button("返回输入"){m.page = .entry}.buttonStyle(ActionStyle())
                    Spacer()
                    if m.needsChrome{
                        Button("连接 Chrome"){m.page = .settings}.buttonStyle(ActionStyle(strong:true))
                    }else{
                        Button("打开清华登录"){m.login()}.buttonStyle(ActionStyle()).disabled(m.connecting)
                    }
                    Button("开始下载 (\(count-skip))"){if skip>0{showSkip=true}else{m.run()}}.buttonStyle(ActionStyle(strong:true)).disabled(!ready || m.busy || !m.isReady || m.needsChrome)
                }
            }
        }.confirmationDialog("停止任务？",isPresented:$showStop,titleVisibility:.visible){
            Button("停止并保留已下载文件"){m.stopping=true;m.send(["command":"stop"])}
        }message:{Text("正在处理的步骤可能需要片刻才能结束。")}
        .confirmationDialog("有 \(skip) 篇缺少 DOI",isPresented:$showSkip,titleVisibility:.visible){
            Button("仅下载其余 \(count-skip) 篇"){m.run()}
        }message:{Text("缺少 DOI 的文献会放进未完成清单。")}
    }
}

struct PaperEditor:View{
    @ObservedObject var m:Store
    @State var paper:Paper
    var clean:String{paper.doi.trimmingCharacters(in:.whitespacesAndNewlines).replacingOccurrences(of:"https://doi.org/",with:"",options:[.anchored,.caseInsensitive])}
    var valid:Bool{clean.range(of:#"^10\.\d{4,9}/\S+$"#,options:.regularExpression) != nil && !m.rows.contains{$0.id != paper.id && $0.doi.lowercased()==clean.lowercased()}}
    var body:some View{
        VStack(alignment:.leading,spacing:14){
            Text("编辑文献 \(paper.id)").font(.title2.bold())
            Text("DOI").font(.headline)
            TextField("10.…",text:$paper.doi).textFieldStyle(.roundedBorder)
            Text("题名").font(.headline)
            TextField("留空时，下载前查询 Crossref",text:$paper.title,axis:.vertical).lineLimit(2...5).textFieldStyle(.roundedBorder)
            if !valid{Text("请填写有效且不重复的 DOI。").smallNote()}
            HStack{Spacer();Button("取消"){m.editing=nil}.keyboardShortcut(.cancelAction)
                Button("保存"){
                    paper.doi=clean;paper.status="pending"
                    if let i=m.rows.firstIndex(where:{$0.id==paper.id}){m.rows[i]=paper}
                    m.editing=nil
                }.keyboardShortcut(.defaultAction).disabled(!valid)}
        }.padding(24).frame(width:460)
    }
}
