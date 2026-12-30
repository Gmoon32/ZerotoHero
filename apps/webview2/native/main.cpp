#define UNICODE
#define _UNICODE
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <dwmapi.h>
#include <wrl.h>
#include <WebView2.h>
#include <nlohmann/json.hpp>
#include <filesystem>
#include <fstream>
#include <thread>
#include <string>
#include <memory>
#include <set>
#include <stdexcept>
using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;
using json = nlohmann::json;
namespace fs = std::filesystem;
constexpr UINT RpcMessage = WM_APP + 1;
const std::wstring origin = L"https://app.zerotohero.local/";
HWND windowHandle{};
HANDLE childInput{}, childOutput{}, processHandle{}, jobHandle{};
std::thread reader;
ComPtr<ICoreWebView2Controller> controller;
ComPtr<ICoreWebView2> webview;
fs::path root;
std::wstring widen(const std::string& s) {
  int n = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, s.data(), (int)s.size(), nullptr, 0);
  std::wstring out(n, 0); if (n) MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), out.data(), n); return out;
}
std::string narrow(const std::wstring& s) {
  int n = WideCharToMultiByte(CP_UTF8, 0, s.data(), (int)s.size(), nullptr, 0, nullptr, nullptr);
  std::string out(n, 0); if (n) WideCharToMultiByte(CP_UTF8, 0, s.data(), (int)s.size(), out.data(), n, nullptr, nullptr); return out;
}
void fail(const wchar_t* message) { MessageBoxW(windowHandle, message, L"ZerotoHero", MB_OK | MB_ICONERROR); if(windowHandle) PostMessageW(windowHandle, WM_CLOSE, 0, 0); }
void post(const std::string& value) { if(webview) webview->PostWebMessageAsJson(widen(value).c_str()); }
bool trusted(const std::wstring& uri) { return uri.rfind(origin, 0) == 0; }
bool external(const std::wstring& uri) { return uri.rfind(L"https://",0)==0 || uri.rfind(L"http://",0)==0; }
bool startSidecar() {
  SECURITY_ATTRIBUTES sa{sizeof(sa), nullptr, TRUE}; HANDLE inRead{}, outWrite{};
  if(!CreatePipe(&inRead,&childInput,&sa,0))return false;
  if(!CreatePipe(&childOutput,&outWrite,&sa,0)){CloseHandle(inRead);CloseHandle(childInput);childInput=nullptr;return false;}
  SetHandleInformation(childInput,HANDLE_FLAG_INHERIT,0); SetHandleInformation(childOutput,HANDLE_FLAG_INHERIT,0);
  STARTUPINFOW si{};si.cb=sizeof(si);si.dwFlags=STARTF_USESTDHANDLES;si.hStdInput=inRead;si.hStdOutput=outWrite;
  // Diagnostics are discarded; protocol stdout never contains core console logs.
  si.hStdError=CreateFileW(L"NUL",GENERIC_WRITE,FILE_SHARE_READ|FILE_SHARE_WRITE,&sa,OPEN_EXISTING,0,nullptr);
  PROCESS_INFORMATION pi{};
  auto executable=root/L"runtime"/L"node.exe";
  std::wstring command=L"\""+executable.wstring()+L"\" \""+(root/L"sidecar.cjs").wstring()+L"\"";
  jobHandle=CreateJobObjectW(nullptr,nullptr);
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limit{};limit.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  if(!jobHandle || !SetInformationJobObject(jobHandle,JobObjectExtendedLimitInformation,&limit,sizeof(limit)))return false;
  BOOL ok=CreateProcessW(executable.c_str(),command.data(),nullptr,nullptr,TRUE,CREATE_NO_WINDOW|CREATE_SUSPENDED,nullptr,root.c_str(),&si,&pi);
  CloseHandle(inRead);CloseHandle(outWrite);if(si.hStdError!=INVALID_HANDLE_VALUE)CloseHandle(si.hStdError);
  if(!ok)return false;
  processHandle=pi.hProcess;
  if(!AssignProcessToJobObject(jobHandle,processHandle)){TerminateProcess(processHandle,1);CloseHandle(pi.hThread);return false;}
  ResumeThread(pi.hThread);CloseHandle(pi.hThread);
  reader=std::thread([] {
    std::string buffer;char chunk[8192];DWORD count{};
    while(ReadFile(childOutput,chunk,sizeof(chunk),&count,nullptr) && count){
      buffer.append(chunk,count);size_t end;
      while((end=buffer.find('\n'))!=std::string::npos){
        auto message=new std::string(buffer.substr(0,end));buffer.erase(0,end+1);
        if(!PostMessageW(windowHandle,RpcMessage,0,reinterpret_cast<LPARAM>(message)))delete message;
      }
      if(buffer.size()>32*1024*1024)break;
    }
    auto message=new std::string(R"({"event":"nativeExit","data":"Tiến trình dữ liệu đã dừng. Hãy mở lại ứng dụng."})");
    if(!PostMessageW(windowHandle,RpcMessage,0,reinterpret_cast<LPARAM>(message)))delete message;
  });return true;
}
void handleRpc(ICoreWebView2WebMessageReceivedEventArgs* args){
  LPWSTR source{}, raw{};args->get_Source(&source);args->get_WebMessageAsJson(&raw);
  std::wstring sourceValue=source?source:L"";CoTaskMemFree(source);
  std::string value=raw?narrow(raw):"";CoTaskMemFree(raw);
  if(!trusted(sourceValue) || value.size()>1'000'000)return;
  std::string id;
  try{
    auto msg=json::parse(value);id=msg.at("id").get<std::string>();auto method=msg.at("method").get<std::string>();
    if(id.size()>80 || !msg.at("args").is_array())throw std::runtime_error("Invalid RPC");
    if(method=="selectStudyFolder"){
      ComPtr<IFileOpenDialog> dialog;
      if(FAILED(CoCreateInstance(CLSID_FileOpenDialog,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&dialog))))throw std::runtime_error("Cannot open folder picker");
      DWORD options{}; dialog->GetOptions(&options); dialog->SetOptions(options|FOS_PICKFOLDERS|FOS_FORCEFILESYSTEM);
      dialog->SetTitle(L"Chọn thư mục lưu học phần");
      auto result=dialog->Show(windowHandle);
      if(result==HRESULT_FROM_WIN32(ERROR_CANCELLED)){post(json{{"id",id},{"result",nullptr}}.dump());return;}
      if(FAILED(result))throw std::runtime_error("Cannot select folder");
      ComPtr<IShellItem> item; dialog->GetResult(&item); PWSTR selected{};
      if(!item || FAILED(item->GetDisplayName(SIGDN_FILESYSPATH,&selected)))throw std::runtime_error("Invalid folder");
      const auto path=narrow(selected);CoTaskMemFree(selected);post(json{{"id",id},{"result",path}}.dump());return;
    }
    if(method=="openExternal"){
      const auto url=widen(msg.at("args").at(0).get<std::string>());
      if(!external(url))throw std::runtime_error("Only HTTP/HTTPS links are supported");
      auto result=reinterpret_cast<INT_PTR>(ShellExecuteW(windowHandle,L"open",url.c_str(),nullptr,nullptr,SW_SHOWNORMAL));
      if(result<=32)throw std::runtime_error("Unable to open browser");post(json{{"id",id},{"result",nullptr}}.dump());return;
    }
    static const std::set<std::string> allowed={"getPreferences","savePreferences","checkForUpdates","listSets","getSet","removeSet","updateSetTitle","updateCardStarred","updateCardsStarred","setAllCardsStarred","getLoginStatus","login","logout","fetchHocPhanBatch","fetchHocPhanSets","fetchHocPhanVocab","fetchSet","cancelSync","abortCurrentSync"};
    if(!allowed.count(method))throw std::runtime_error("Unsupported method");
    value+='\n';DWORD written{};
    if(!WriteFile(childInput,value.data(),(DWORD)value.size(),&written,nullptr) || written!=value.size())throw std::runtime_error("Data process unavailable");
  }catch(const std::exception& e){post(json{{"id",id},{"error",e.what()}}.dump());}
}
void initializeWebview(){
  PWSTR local{};SHGetKnownFolderPath(FOLDERID_LocalAppData,0,nullptr,&local);
  fs::path profile=fs::path(local?local:L".")/L"ZerotoHero"/L"WebView2";CoTaskMemFree(local);
  wchar_t profileOverride[32768];
  DWORD overrideLength=GetEnvironmentVariableW(L"ZTH_WEBVIEW_PROFILE",profileOverride,32768);
  if(overrideLength>0 && overrideLength<32768)profile=fs::path(profileOverride);
  HRESULT hr=CreateCoreWebView2EnvironmentWithOptions(nullptr,profile.c_str(),nullptr,
    Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>([](HRESULT result,ICoreWebView2Environment* env)->HRESULT{
      if(FAILED(result)||!env){fail(L"Cần Microsoft Edge WebView2 Evergreen Runtime để mở ứng dụng.");return S_OK;}
      return env->CreateCoreWebView2Controller(windowHandle,Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>([](HRESULT result,ICoreWebView2Controller* created)->HRESULT{
        if(FAILED(result)||!created){fail(L"Không tạo được cửa sổ WebView2.");return S_OK;}
        controller=created;controller->get_CoreWebView2(&webview);RECT rect;GetClientRect(windowHandle,&rect);controller->put_Bounds(rect);
        ComPtr<ICoreWebView2_3> localAssets;
        if(FAILED(webview.As(&localAssets)) || FAILED(localAssets->SetVirtualHostNameToFolderMapping(L"app.zerotohero.local",(root/L"ui").c_str(),COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_DENY_CORS))){fail(L"Không ánh xạ được tài nguyên giao diện.");return S_OK;}
        ComPtr<ICoreWebView2Settings> settings;webview->get_Settings(&settings);settings->put_AreDevToolsEnabled(FALSE);settings->put_AreDefaultContextMenusEnabled(FALSE);settings->put_AreHostObjectsAllowed(FALSE);
        EventRegistrationToken token{};
        webview->add_WebMessageReceived(Callback<ICoreWebView2WebMessageReceivedEventHandler>([](ICoreWebView2*,ICoreWebView2WebMessageReceivedEventArgs* args)->HRESULT{handleRpc(args);return S_OK;}).Get(),&token);
        webview->add_NavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>([](ICoreWebView2*,ICoreWebView2NavigationStartingEventArgs* args)->HRESULT{LPWSTR uri{};args->get_Uri(&uri);if(!trusted(uri?uri:L""))args->put_Cancel(TRUE);CoTaskMemFree(uri);return S_OK;}).Get(),&token);
        webview->add_NewWindowRequested(Callback<ICoreWebView2NewWindowRequestedEventHandler>([](ICoreWebView2*,ICoreWebView2NewWindowRequestedEventArgs* args)->HRESULT{args->put_Handled(TRUE);LPWSTR uri{};BOOL user{};args->get_IsUserInitiated(&user);args->get_Uri(&uri);if(user&&uri&&external(uri))ShellExecuteW(windowHandle,L"open",uri,nullptr,nullptr,SW_SHOWNORMAL);CoTaskMemFree(uri);return S_OK;}).Get(),&token);
        webview->Navigate((origin+L"index.html").c_str());return S_OK;
      }).Get());
    }).Get());
  if(FAILED(hr))fail(L"Không khởi tạo được WebView2. Kiểm tra Evergreen Runtime.");
}
LRESULT CALLBACK wndProc(HWND hwnd,UINT msg,WPARAM wp,LPARAM lp){
  switch(msg){
    case WM_SIZE:if(controller){RECT r;GetClientRect(hwnd,&r);controller->put_Bounds(r);}return 0;
    case WM_GETMINMAXINFO:{auto info=reinterpret_cast<MINMAXINFO*>(lp);info->ptMinTrackSize={400,600};return 0;}
    case RpcMessage:{std::unique_ptr<std::string> value(reinterpret_cast<std::string*>(lp));post(*value);return 0;}
    case WM_DESTROY:if(controller)controller->Close();controller.Reset();webview.Reset();PostQuitMessage(0);return 0;
  }return DefWindowProcW(hwnd,msg,wp,lp);
}
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,LPWSTR,int show){
  if(FAILED(CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED)))return 1;
  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  wchar_t exe[32768];GetModuleFileNameW(nullptr,exe,32768);root=fs::path(exe).parent_path();
  WNDCLASSW wc{};wc.lpfnWndProc=wndProc;wc.hInstance=instance;wc.lpszClassName=L"ZerotoHeroWebView2";wc.hCursor=LoadCursor(nullptr,IDC_ARROW);RegisterClassW(&wc);
  windowHandle=CreateWindowExW(0,wc.lpszClassName,L"ZerotoHero — Góc học tập",WS_OVERLAPPEDWINDOW,CW_USEDEFAULT,CW_USEDEFAULT,1360,920,nullptr,nullptr,instance,nullptr);
  if(!windowHandle){CoUninitialize();return 1;}
  COLORREF captionColor=RGB(246,241,234), textColor=RGB(60,43,35), borderColor=RGB(230,219,207);
  DwmSetWindowAttribute(windowHandle,DWMWA_CAPTION_COLOR,&captionColor,sizeof(captionColor));
  DwmSetWindowAttribute(windowHandle,DWMWA_TEXT_COLOR,&textColor,sizeof(textColor));
  DwmSetWindowAttribute(windowHandle,DWMWA_BORDER_COLOR,&borderColor,sizeof(borderColor));
  if(!fs::exists(root/L"ui"/L"index.html") || !startSidecar())fail(L"Thiếu tài nguyên ứng dụng. Hãy chạy pnpm build:webview2 rồi build:native.");
  else initializeWebview();
  ShowWindow(windowHandle,show);MSG msg{};while(GetMessageW(&msg,nullptr,0,0)>0){TranslateMessage(&msg);DispatchMessageW(&msg);}
  if(jobHandle){TerminateJobObject(jobHandle,0);CloseHandle(jobHandle);}if(childInput)CloseHandle(childInput);
  if(reader.joinable())reader.join();if(childOutput)CloseHandle(childOutput);if(processHandle)CloseHandle(processHandle);
  CoUninitialize();return 0;
}
