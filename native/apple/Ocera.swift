import Foundation
import Network
import WebKit
#if os(iOS)
import UIKit
#else
import Cocoa
#endif

// Keep a stable, secure localhost origin for WebCrypto, modules and IndexedDB.
// A new loopback request can only access files bundled with the application.
final class LocalSite {
    let listener:NWListener
    let queue=DispatchQueue(label:"Ocera.local")
    let root:URL
    let port:UInt16
    init() throws {
        #if os(iOS)
        port=41972
        #else
        port=41971
        #endif
        root=Bundle.main.resourceURL!.appendingPathComponent("dist",isDirectory:true)
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = .hostPort(host:"127.0.0.1",port:NWEndpoint.Port(rawValue:port)!)
        listener=try NWListener(using:params)
    }
    func start(_ load:@escaping(URL?)->Void){
        listener.stateUpdateHandler = { [weak self] state in
            guard let self=self else{return}
            switch state {
            case .ready:
                DispatchQueue.main.async{load(URL(string:"http://127.0.0.1:\(self.port)/?native=1"))}
            case .failed:
                DispatchQueue.main.async{load(nil)}
            default:break
            }
        }
        listener.newConnectionHandler = { [weak self] conn in
            guard let self else{return}
            conn.start(queue:self.queue)
            self.read(conn,Data())
            self.queue.asyncAfter(deadline:.now()+12){conn.cancel()}
        }
        listener.start(queue:queue)
    }
    func read(_ conn:NWConnection,_ prefix:Data){
        conn.receive(minimumIncompleteLength:1,maximumLength:16384){ [weak self] data,_,done,error in
            guard let self,let data,error==nil,prefix.count+data.count<=32768 else{conn.cancel();return}
            var request=prefix;request.append(data)
            let text=String(decoding:request,as:UTF8.self)
            guard text.contains("\r\n\r\n") else{if done{conn.cancel()}else{self.read(conn,request)};return}
            let lines=text.components(separatedBy:"\r\n")
            let first=lines[0].split(separator:" ")
            guard first.count==3,first[0]=="GET",lines.contains(where:{$0.lowercased()=="host: 127.0.0.1:\(self.port)"})else{conn.cancel();return}
            var name=String(first[1].prefix(while:{$0 != "?"}))
            if name=="/"{name="/index.html"}
            guard name.first=="/",!name.contains(".."),!name.contains("%"),!name.contains("\\")else{conn.cancel();return}
            let file=self.root.appendingPathComponent(String(name.dropFirst()))
            let types=["html":"text/html","js":"application/javascript","json":"application/json","css":"text/css","svg":"image/svg+xml","webp":"image/webp","png":"image/png","jpg":"image/jpeg","webmanifest":"application/manifest+json","woff2":"font/woff2"]
            let type=types[file.pathExtension]
            let bytes=type != nil ? try? Data(contentsOf:file) : nil
            let status=bytes == nil ? "404 Not Found":"200 OK"
            var response=Data("HTTP/1.1 \(status)\r\nContent-Type: \(type ?? "text/plain")\r\nCache-Control: no-store\r\nX-Frame-Options: DENY\r\nConnection: close\r\nContent-Length: \(bytes?.count ?? 0)\r\n\r\n".utf8)
            if let bytes{response.append(bytes)}
            conn.send(content:response,completion:.contentProcessed{_ in conn.cancel()})
        }
    }
}

@MainActor final class Host:NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    let site=try? LocalSite()
    let web:WKWebView
    #if os(iOS)
    weak var controller:UIViewController?
    #endif
    override init(){
        let config=WKWebViewConfiguration()
        web=WKWebView(frame:.zero,configuration:config)
        super.init()
        web.navigationDelegate=self
        web.uiDelegate=self
        web.configuration.userContentController.add(self,name:"oceraExport")
    }
    func load(){
        guard let site else{failed();return}
        site.start{[weak self] url in
            guard let url else{self?.failed();return}
            self?.web.load(URLRequest(url:url))
        }
    }
    func failed(){web.loadHTMLString("<h2>Ocera</h2><p>本机服务端口被占用，请关闭其他 Ocera 独立窗口后重试。已保存的文稿仍在本机。</p>",baseURL:nil)}
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
        let url=action.request.url
        let allowed=url?.host=="127.0.0.1" && url?.port==Int(site?.port ?? 0)
        decisionHandler(allowed || url?.absoluteString=="about:blank" ? .allow:.cancel)
    }
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView){webView.reload()}
    func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping(Bool)->Void){
        #if os(iOS)
        guard let controller else{completionHandler(false);return}
        let alert=UIAlertController(title:"Ocera",message:message,preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:"取消",style:.cancel){_ in completionHandler(false)})
        alert.addAction(UIAlertAction(title:"确定",style:.default){_ in completionHandler(true)})
        controller.present(alert,animated:true)
        #else
        let alert=NSAlert()
        alert.messageText=message
        alert.addButton(withTitle:"确定")
        alert.addButton(withTitle:"取消")
        completionHandler(alert.runModal() == .alertFirstButtonReturn)
        #endif
    }
    #if os(macOS)
    func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping([URL]?)->Void){
        let panel=NSOpenPanel()
        panel.allowsMultipleSelection=parameters.allowsMultipleSelection
        completionHandler(panel.runModal() == .OK ? panel.urls:nil)
    }
    #endif
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage){
        guard message.frameInfo.isMainFrame,message.frameInfo.securityOrigin.host=="127.0.0.1",
              let payload=message.body as? [String:String],let name=payload["title"],let body=payload["data"],
              !name.contains("/"),name != ".",name != ".." else{return}
        do{
            #if os(iOS)
            let folder=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
            let url=folder.appendingPathComponent(name)
            try body.write(to:url,atomically:true,encoding:.utf8)
            let save=UIDocumentPickerViewController(forExporting:[url],asCopy:false)
            controller?.present(save,animated:true)
            #else
            let save=NSSavePanel();save.nameFieldStringValue=name
            if save.runModal() == .OK,let url=save.url{try body.write(to:url,atomically:true,encoding:.utf8)}
            #endif
        }catch{
            #if os(iOS)
            let alert=UIAlertController(title:"保存失败",message:error.localizedDescription,preferredStyle:.alert)
            alert.addAction(UIAlertAction(title:"确定",style:.default));controller?.present(alert,animated:true)
            #else
            NSAlert(error:error).runModal()
            #endif
        }
    }
}
#if os(iOS)
@main class App:UIResponder,UIApplicationDelegate {}
class Scene:UIResponder,UIWindowSceneDelegate{
    var window:UIWindow?
    let host=Host()
    func scene(_ scene:UIScene,willConnectTo session:UISceneSession,options connectionOptions:UIScene.ConnectionOptions){
        guard let scene=scene as? UIWindowScene else{return}
        let w=UIWindow(windowScene:scene)
        window=w
        let vc=UIViewController()
        vc.view.backgroundColor = .systemBackground
        w.rootViewController=vc
        host.controller=vc
        let view=host.web
        view.translatesAutoresizingMaskIntoConstraints=false
        view.scrollView.contentInsetAdjustmentBehavior = .never
        vc.view.addSubview(view)
        let safe=vc.view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([view.leadingAnchor.constraint(equalTo:safe.leadingAnchor),view.trailingAnchor.constraint(equalTo:safe.trailingAnchor),view.topAnchor.constraint(equalTo:safe.topAnchor),view.bottomAnchor.constraint(equalTo:safe.bottomAnchor)])
        w.makeKeyAndVisible()
        host.load()
    }
    func sceneWillResignActive(_ scene:UIScene){host.web.evaluateJavaScript("window.dispatchEvent(new Event('pagehide'))")}
}
#else
@main @MainActor final class App:NSObject,NSApplicationDelegate {
    let host=Host()
    var window:NSWindow!
    static func main(){
        let app=NSApplication.shared
        let delegate=App()
        app.delegate=delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate){app.run()}
    }
    func applicationDidFinishLaunching(_ notification:Notification){
        let bar=NSMenu(),root=NSMenuItem(),editor=NSMenuItem()
        bar.addItem(root);bar.addItem(editor)
        let app=NSMenu(title:"Ocera")
        app.addItem(withTitle:"退出 Ocera",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        root.submenu=app
        let edit=NSMenu(title:"编辑")
        for (title,action,key) in [("撤销","undo:","z"),("重做","redo:","Z"),("剪切","cut:","x"),("拷贝","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")]{
            edit.addItem(withTitle:title,action:NSSelectorFromString(action),keyEquivalent:key)
        }
        editor.submenu=edit
        NSApp.mainMenu=bar
        window=NSWindow(contentRect:NSRect(x:0,y:0,width:1260,height:820),styleMask:[.titled,.resizable,.closable,.miniaturizable],backing:.buffered,defer:false)
        window.title="Ocera";window.isReleasedWhenClosed=false
        window.minSize=NSSize(width:480,height:410)
        window.contentView=host.web
        window.center();window.setFrameAutosaveName("OceraWindow")
        window.makeKeyAndOrderFront(nil)
        host.load()
        NSApp.activate(ignoringOtherApps:true)
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool{true}
    func applicationShouldTerminate(_ sender:NSApplication)->NSApplication.TerminateReply{
        host.web.evaluateJavaScript("window.dispatchEvent(new Event('pagehide'));document.querySelector('.saving.failed')===null"){value,_ in
            DispatchQueue.main.asyncAfter(deadline:.now()+0.4){self.host.web.evaluateJavaScript("!document.querySelector('.saving.failed,.saving.busy')"){ok,_ in
                if ok as? Bool == false{
                    let a=NSAlert();a.messageText="仍有写入未完成，是否继续退出？";a.addButton(withTitle:"返回");a.addButton(withTitle:"退出")
                    sender.reply(toApplicationShouldTerminate:a.runModal() == .alertSecondButtonReturn)
                }else{sender.reply(toApplicationShouldTerminate:true)}
            }}
        }
        return .terminateLater
    }
}
#endif
