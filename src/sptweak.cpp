#define NOMINMAX
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif

#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <tlhelp32.h>
#include <psapi.h>
#include <objidl.h>
#include <gdiplus.h>
#include <shlwapi.h>
#include <wincrypt.h>
#include <shellapi.h>
#include <urlmon.h>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

using namespace Gdiplus;

static const wchar_t* OSD_CLASS = L"SptweakOSD";
static const UINT WM_APP_OSD_UPDATE = WM_APP + 1;

static HWND g_osdHwnd = nullptr;
static DWORD g_osdDuration = 3500;
static int g_osdOpacity = 96;
static std::string g_osdCorner = "tr";
static const UINT WM_APP_HOTKEYS = WM_APP + 2;
static std::string g_keys[4];
static HMODULE g_module = nullptr;
static std::string g_latest;   // тег последнего релиза на GitHub
static volatile int g_keysFailed = 0;
static volatile bool g_gaming = false;
static bool g_gameOn = false, g_gameHideOsd = true, g_lowered = false;
static int g_osdX = 0, g_osdY = 0, g_osdDir = -1, g_osdAlpha = 245;
static const DWORD OSD_IN_MS = 350, OSD_OUT_MS = 250;
static DWORD g_osdShownAt = 0;
static CRITICAL_SECTION g_osdCs;
static std::wstring g_osdTitle;
static std::wstring g_osdArtist;
static COLORREF g_osdAccent = RGB(30, 215, 96);
static Bitmap* g_osdCover = nullptr;

static void Log(const char* msg) {
    FILE* f = nullptr;
    char path[MAX_PATH + 32] = {};
    GetTempPathA(MAX_PATH, path);
    strcat(path, "sptweak_log.txt");
    fopen_s(&f, path, "a");
    if (f) { fprintf(f, "%s\n", msg); fclose(f); }
}

static std::wstring Utf8ToWide(const std::string& s) {
    if (s.empty()) return L"";
    int len = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), nullptr, 0);
    if (len <= 0) return L"";
    std::wstring w(len, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), &w[0], len);
    return w;
}

static COLORREF HexToColor(const std::string& hex, COLORREF fallback) {
    std::string h = hex;
    if (!h.empty() && h[0] == '#') h = h.substr(1);
    if (h.size() != 6) return fallback;
    unsigned int r = 0, g = 0, b = 0;
    if (sscanf(h.c_str(), "%02x%02x%02x", &r, &g, &b) == 3) return RGB(r, g, b);
    return fallback;
}

static std::string GetJsonString(const std::string& json, const std::string& key) {
    std::string pat = "\"" + key + "\"";
    size_t pos = json.find(pat);
    if (pos == std::string::npos) return "";
    pos = json.find(':', pos + pat.size());
    if (pos == std::string::npos) return "";
    pos = json.find('"', pos + 1);
    if (pos == std::string::npos) return "";

    std::string out;
    for (size_t i = pos + 1; i < json.size(); ++i) {
        char c = json[i];
        if (c == '\\' && i + 1 < json.size()) {
            char n = json[++i];
            if (n == 'n') out.push_back('\n');
            else if (n == 'r') out.push_back('\r');
            else if (n == 't') out.push_back('\t');
            else if (n == '"') out.push_back('"');
            else if (n == '\\') out.push_back('\\');
            else if (n == 'u' && i + 4 < json.size()) {
                unsigned int code = 0;
                sscanf(json.substr(i + 1, 4).c_str(), "%04x", &code);
                i += 4;
                if (code < 0x80) out.push_back((char)code);
                else if (code < 0x800) {
                    out.push_back((char)(0xC0 | (code >> 6)));
                    out.push_back((char)(0x80 | (code & 0x3F)));
                } else {
                    out.push_back((char)(0xE0 | (code >> 12)));
                    out.push_back((char)(0x80 | ((code >> 6) & 0x3F)));
                    out.push_back((char)(0x80 | (code & 0x3F)));
                }
            } else out.push_back(n);
        } else if (c == '"') {
            break;
        } else {
            out.push_back(c);
        }
    }
    return out;
}

static Bitmap* DecodeBase64ToBitmap(const std::string& dataUrl) {
    size_t comma = dataUrl.find(',');
    if (comma == std::string::npos) return nullptr;
    std::string b64 = dataUrl.substr(comma + 1);
    if (b64.empty()) return nullptr;

    DWORD outLen = 0;
    if (!CryptStringToBinaryA(b64.c_str(), (DWORD)b64.size(), CRYPT_STRING_BASE64, nullptr, &outLen, nullptr, nullptr))
        return nullptr;
    if (outLen == 0) return nullptr;

    std::vector<BYTE> buf(outLen);
    if (!CryptStringToBinaryA(b64.c_str(), (DWORD)b64.size(), CRYPT_STRING_BASE64, buf.data(), &outLen, nullptr, nullptr))
        return nullptr;

    IStream* stream = SHCreateMemStream(buf.data(), outLen);
    if (!stream) return nullptr;

    Bitmap* bmp = Bitmap::FromStream(stream);
    Bitmap* result = nullptr;
    if (bmp && bmp->GetLastStatus() == Ok) {
        result = bmp->Clone(0, 0, bmp->GetWidth(), bmp->GetHeight(), PixelFormat32bppARGB);
    }
    if (bmp) delete bmp;
    stream->Release();
    return result;
}

static void TrimAllSpotify() {
    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap == INVALID_HANDLE_VALUE) return;

    PROCESSENTRY32 pe{};
    pe.dwSize = sizeof(pe);
    if (Process32First(snap, &pe)) {
        do {
            if (_stricmp(pe.szExeFile, "Spotify.exe") == 0) {
                HANDLE h = OpenProcess(PROCESS_SET_QUOTA | PROCESS_QUERY_INFORMATION, FALSE, pe.th32ProcessID);
                if (h) {
                    EmptyWorkingSet(h);
                    SetProcessWorkingSetSize(h, (SIZE_T)-1, (SIZE_T)-1);
                    CloseHandle(h);
                }
            }
        } while (Process32Next(snap, &pe));
    }
    CloseHandle(snap);
}

static void SetSpotifyPriority(DWORD priority) {
    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap == INVALID_HANDLE_VALUE) return;
    PROCESSENTRY32 pe{};
    pe.dwSize = sizeof(pe);
    if (Process32First(snap, &pe)) {
        do {
            if (_stricmp(pe.szExeFile, "Spotify.exe") == 0) {
                HANDLE h = OpenProcess(PROCESS_SET_INFORMATION, FALSE, pe.th32ProcessID);
                if (h) { SetPriorityClass(h, priority); CloseHandle(h); }
            }
        } while (Process32Next(snap, &pe));
    }
    CloseHandle(snap);
}

// Полный экран: эксклюзивный или окно без рамки на весь монитор
static std::string ForegroundExe() {
    DWORD pid = 0;
    GetWindowThreadProcessId(GetForegroundWindow(), &pid);
    char path[MAX_PATH * 2] = {};
    DWORD len = sizeof(path);
    HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (h) { QueryFullProcessImageNameA(h, 0, path, &len); CloseHandle(h); }
    return path;
}

// Игра из библиотеки Steam, Epic или Riot, в том числе в обычном окне
static bool IsGameFolder(std::string p) {
    for (char& ch : p) ch = (char)tolower((unsigned char)ch);
    if (p.find("launcher") != std::string::npos || p.find("riot client") != std::string::npos ||
        p.find("wallpaper_engine") != std::string::npos) return false;
    return p.find("\\steamapps\\common\\") != std::string::npos ||
           p.find("\\epic games\\") != std::string::npos ||
           p.find("\\riot games\\") != std::string::npos;
}

static bool IsFullscreenNow() {
    QUERY_USER_NOTIFICATION_STATE s;
    if (SUCCEEDED(SHQueryUserNotificationState(&s)) && (s == QUNS_BUSY || s == QUNS_RUNNING_D3D_FULL_SCREEN))
        return true;
    HWND w = GetForegroundWindow();
    if (!w || w == GetShellWindow()) return false;
    char cls[64] = {};
    GetClassNameA(w, cls, sizeof(cls));
    if (strcmp(cls, "Progman") == 0 || strcmp(cls, "WorkerW") == 0) return false;
    if ((GetWindowLongA(w, GWL_STYLE) & WS_CAPTION) == WS_CAPTION) return false;
    RECT r{};
    MONITORINFO mi{};
    mi.cbSize = sizeof(mi);
    if (!GetWindowRect(w, &r) || !GetMonitorInfoA(MonitorFromWindow(w, MONITOR_DEFAULTTONEAREST), &mi)) return false;
    return r.left <= mi.rcMonitor.left && r.top <= mi.rcMonitor.top &&
           r.right >= mi.rcMonitor.right && r.bottom >= mi.rcMonitor.bottom;
}

static void UpdateGameMode(const std::string& body) {
    g_gameOn = GetJsonString(body, "on") == "1";
    g_gameHideOsd = GetJsonString(body, "osd") == "1";
    g_gaming = g_gameOn && (IsGameFolder(ForegroundExe()) || IsFullscreenNow());
    bool lower = g_gaming && GetJsonString(body, "prio") == "1";
    if (lower) SetSpotifyPriority(BELOW_NORMAL_PRIORITY_CLASS);
    else if (g_lowered) SetSpotifyPriority(NORMAL_PRIORITY_CLASS);
    g_lowered = lower;
}

static void OsdPaint(HWND hwnd) {
    PAINTSTRUCT ps;
    HDC hdc = BeginPaint(hwnd, &ps);

    RECT rc{};
    GetClientRect(hwnd, &rc);
    int W = rc.right, H = rc.bottom;

    std::wstring title, artist;
    COLORREF accent;
    Bitmap* coverCopy = nullptr;

    EnterCriticalSection(&g_osdCs);
    title = g_osdTitle;
    artist = g_osdArtist;
    accent = g_osdAccent;
    if (g_osdCover) {
        coverCopy = g_osdCover->Clone(0, 0, g_osdCover->GetWidth(), g_osdCover->GetHeight(), PixelFormat32bppARGB);
    }
    LeaveCriticalSection(&g_osdCs);

    HDC memDC = CreateCompatibleDC(hdc);
    HBITMAP memBmp = CreateCompatibleBitmap(hdc, W, H);
    HGDIOBJ old = SelectObject(memDC, memBmp);

    Graphics g(memDC);
    g.SetSmoothingMode(SmoothingModeAntiAlias);
    g.SetTextRenderingHint(TextRenderingHintClearTypeGridFit);

    SolidBrush bg(Color(255, 20, 20, 22));
    g.FillRectangle(&bg, 0, 0, W, H);

    int ar = GetRValue(accent), ag = GetGValue(accent), ab = GetBValue(accent);
    SolidBrush accentBrush(Color(255, ar, ag, ab));
    DWORD elapsed = GetTickCount() - g_osdShownAt;
    REAL part = elapsed < g_osdDuration ? 1.0f - (REAL)elapsed / g_osdDuration : 0.0f;
    g.FillRectangle(&accentBrush, 0.0f, 0.0f, W * part, 3.0f);

    Pen border(Color(26, 255, 255, 255), 1);
    g.DrawRectangle(&border, 0, 0, W - 1, H - 1);

    int coverSize = 56;
    int coverX = 14;
    int coverY = 3 + (H - 3 - coverSize) / 2;

    if (coverCopy) {
        GraphicsPath path;
        int rad = 8;
        path.AddArc(coverX, coverY, rad * 2, rad * 2, 180, 90);
        path.AddArc(coverX + coverSize - rad * 2, coverY, rad * 2, rad * 2, 270, 90);
        path.AddArc(coverX + coverSize - rad * 2, coverY + coverSize - rad * 2, rad * 2, rad * 2, 0, 90);
        path.AddArc(coverX, coverY + coverSize - rad * 2, rad * 2, rad * 2, 90, 90);
        path.CloseFigure();
        g.SetClip(&path);
        g.DrawImage(coverCopy, coverX, coverY, coverSize, coverSize);
        g.ResetClip();
    } else {
        SolidBrush ph(Color(255, 42, 42, 48));
        g.FillRectangle(&ph, coverX, coverY, coverSize, coverSize);
    }

    int textX = coverX + coverSize + 12;
    int textW = W - textX - 14;

    FontFamily ff(L"Segoe UI");
    Font fontTitle(&ff, 15, FontStyleBold, UnitPixel);
    Font fontArtist(&ff, 12, FontStyleRegular, UnitPixel);

    StringFormat sf;
    sf.SetTrimming(StringTrimmingEllipsisCharacter);
    sf.SetFormatFlags(StringFormatFlagsNoWrap);
    sf.SetLineAlignment(StringAlignmentCenter);

    SolidBrush white(Color(255, 255, 255, 255));
    SolidBrush grey(Color(255, 179, 179, 179));

    RectF rTitle((REAL)textX, 14.0f, (REAL)textW, 28.0f);
    g.DrawString(title.c_str(), -1, &fontTitle, rTitle, &sf, &white);

    RectF rArtist((REAL)textX, 44.0f, (REAL)textW, 24.0f);
    g.DrawString(artist.c_str(), -1, &fontArtist, rArtist, &sf, &grey);

    BitBlt(hdc, 0, 0, W, H, memDC, 0, 0, SRCCOPY);

    SelectObject(memDC, old);
    DeleteObject(memBmp);
    DeleteDC(memDC);
    EndPaint(hwnd, &ps);

    if (coverCopy) delete coverCopy;
}

// Пружинистый выезд из-за края и мягкий уход
static void OsdAnimate(HWND hwnd) {
    DWORD t = GetTickCount() - g_osdShownAt;
    float e = 1.0f;
    if (t < OSD_IN_MS) {
        float p = (float)t / OSD_IN_MS - 1.0f;
        e = 1.0f + 2.7f * p * p * p + 1.7f * p * p;
    } else if (t + OSD_OUT_MS > g_osdDuration) {
        float q = (float)(t + OSD_OUT_MS - g_osdDuration) / OSD_OUT_MS;
        if (q > 1.0f) q = 1.0f;
        e = 1.0f - q * q * q;
    }
    int y = g_osdY + (int)(g_osdDir * (1.0f - e) * 104);
    float a = e < 0 ? 0 : (e > 1 ? 1 : e);
    SetLayeredWindowAttributes(hwnd, 0, (BYTE)(g_osdAlpha * a), LWA_ALPHA);
    SetWindowPos(hwnd, HWND_TOPMOST, g_osdX, y, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE);
}

// Окно Spotify ищем по процессу: заголовок меняется вместе с треком
static BOOL CALLBACK FindSpotifyWindow(HWND w, LPARAM out) {
    DWORD pid = 0;
    GetWindowThreadProcessId(w, &pid);
    char cls[64] = {};
    GetClassNameA(w, cls, sizeof(cls));
    if (pid == GetCurrentProcessId() && strncmp(cls, "Chrome_WidgetWin_", 17) == 0 && GetWindowTextLengthA(w) > 0) {
        *(HWND*)out = w;
        return FALSE;
    }
    return TRUE;
}

static void MediaCommand(int cmd) {
    HWND w = nullptr;
    EnumWindows(FindSpotifyWindow, (LPARAM)&w);
    if (w) PostMessageW(w, WM_APPCOMMAND, (WPARAM)w, MAKELPARAM(0, cmd));
}

// Выполняется в потоке окна OSD: только он получает WM_HOTKEY
static void RegisterHotkeys(HWND hwnd) {
    int failed = 0;
    EnterCriticalSection(&g_osdCs);
    for (int i = 0; i < 4; ++i) {
        UnregisterHotKey(hwnd, 100 + i);
        unsigned int mods = 0, vk = 0;
        if (sscanf(g_keys[i].c_str(), "%u,%u", &mods, &vk) == 2 && vk)
            if (!RegisterHotKey(hwnd, 100 + i, mods | MOD_NOREPEAT, vk)) failed |= 1 << i;
    }
    LeaveCriticalSection(&g_osdCs);
    g_keysFailed = failed;
}

static LRESULT CALLBACK OsdWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    switch (msg) {
    case WM_PAINT:
        OsdPaint(hwnd);
        return 0;
    case WM_TIMER:
        if (wParam == 1) {
            if (GetTickCount() - g_osdShownAt >= g_osdDuration) {
                KillTimer(hwnd, 1);
                ShowWindow(hwnd, SW_HIDE);
            } else {
                OsdAnimate(hwnd);
                InvalidateRect(hwnd, nullptr, FALSE);
            }
        }
        return 0;
    case WM_APP_OSD_UPDATE: {
        bool visible = IsWindowVisible(hwnd) != 0;
        // уже на экране: не выезжаем заново, только обновляем
        g_osdShownAt = GetTickCount() - (visible ? OSD_IN_MS : 0);
        RECT work{}, me{};
        SystemParametersInfoW(SPI_GETWORKAREA, 0, &work, 0);
        GetWindowRect(hwnd, &me);
        EnterCriticalSection(&g_osdCs);
        std::string corner = g_osdCorner;
        g_osdAlpha = g_osdOpacity * 255 / 100;
        LeaveCriticalSection(&g_osdCs);
        bool left = corner == "tl" || corner == "bl";
        bool bottom = corner == "bl" || corner == "br";
        g_osdX = left ? work.left + 16 : work.right - (me.right - me.left) - 16;
        g_osdY = bottom ? work.bottom - (me.bottom - me.top) - 16 : work.top + 16;
        g_osdDir = bottom ? 1 : -1;
        OsdAnimate(hwnd);
        InvalidateRect(hwnd, nullptr, FALSE);
        ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        SetTimer(hwnd, 1, 15, nullptr);
        return 0;
    }
    case WM_APP_HOTKEYS:
        RegisterHotkeys(hwnd);
        return 0;
    case WM_HOTKEY:
        if (wParam == 100) MediaCommand(APPCOMMAND_MEDIA_NEXTTRACK);
        else if (wParam == 101) MediaCommand(APPCOMMAND_MEDIA_PREVIOUSTRACK);
        else if (wParam == 102) MediaCommand(APPCOMMAND_MEDIA_PLAY_PAUSE);
        else if (wParam == 103) PostMessageW(hwnd, WM_APP_OSD_UPDATE, 0, 0);
        return 0;
    case WM_DESTROY:
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(hwnd, msg, wParam, lParam);
}

static DWORD WINAPI OsdThread(LPVOID) {
    GdiplusStartupInput gsi;
    ULONG_PTR token = 0;
    GdiplusStartup(&token, &gsi, nullptr);

    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = OsdWndProc;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.lpszClassName = OSD_CLASS;
    wc.hCursor = LoadCursor(nullptr, IDC_ARROW);
    RegisterClassExW(&wc);

    RECT work{};
    SystemParametersInfoW(SPI_GETWORKAREA, 0, &work, 0);
    const int W = 380, H = 88;
    int x = work.right - W - 16;
    int y = work.top + 16;

    g_osdHwnd = CreateWindowExW(
        WS_EX_TOPMOST | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT,
        OSD_CLASS, L"sptweak-osd", WS_POPUP,
        x, y, W, H, nullptr, nullptr, wc.hInstance, nullptr
    );

    if (g_osdHwnd) {
        SetLayeredWindowAttributes(g_osdHwnd, 0, 245, LWA_ALPHA);
        HRGN rgn = CreateRoundRectRgn(0, 0, W + 1, H + 1, 16, 16);
        SetWindowRgn(g_osdHwnd, rgn, TRUE);

        HMODULE dwm = LoadLibraryW(L"dwmapi.dll");
        if (dwm) {
            typedef HRESULT (WINAPI *DwmSetAttr_t)(HWND, DWORD, LPCVOID, DWORD);
            auto fn = (DwmSetAttr_t)GetProcAddress(dwm, "DwmSetWindowAttribute");
            if (fn) {
                DWORD pref = 2;
                fn(g_osdHwnd, 33, &pref, sizeof(pref));
            }
        }
    }

    MSG msg;
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }

    GdiplusShutdown(token);
    return 0;
}

// ---------- Discord Rich Presence ----------
static HANDLE g_ds = INVALID_HANDLE_VALUE;
static std::string g_dsId, g_dsLast;

static std::string JsonEscape(const std::string& s) {
    std::string o;
    for (unsigned char ch : s) {
        if (ch == '"' || ch == '\\') { o += '\\'; o += (char)ch; }
        else if (ch < 0x20) o += ' ';
        else o += (char)ch;
    }
    return o;
}

static void DiscordClose() {
    if (g_ds != INVALID_HANDLE_VALUE) CloseHandle(g_ds);
    g_ds = INVALID_HANDLE_VALUE;
    g_dsLast.clear();
}

// Отправляет кадр и вычитывает ответ, не зависая дольше секунды
static bool DiscordSend(int op, const std::string& json) {
    int head[2] = { op, (int)json.size() };
    std::string frame((char*)head, sizeof(head));
    frame += json;
    DWORD n = 0;
    if (!WriteFile(g_ds, frame.data(), (DWORD)frame.size(), &n, nullptr)) return false;
    for (int i = 0; i < 100; ++i) {
        DWORD avail = 0;
        if (!PeekNamedPipe(g_ds, nullptr, 0, nullptr, &avail, nullptr)) return false;
        if (avail) {
            std::vector<char> buf(avail);
            return ReadFile(g_ds, buf.data(), avail, &n, nullptr) != 0;
        }
        Sleep(10);
    }
    return false;
}

static void DiscordUpdate(const std::string& body) {
    std::string id = GetJsonString(body, "id");
    bool on = GetJsonString(body, "on") == "1" && !id.empty();
    if (id != g_dsId) { DiscordClose(); g_dsId = id; }
    if (!on && g_ds == INVALID_HANDLE_VALUE) return;

    if (g_ds == INVALID_HANDLE_VALUE) {
        for (int i = 0; i < 10 && g_ds == INVALID_HANDLE_VALUE; ++i) {
            std::string name = "\\\\.\\pipe\\discord-ipc-" + std::to_string(i);
            g_ds = CreateFileA(name.c_str(), GENERIC_READ | GENERIC_WRITE, 0, nullptr, OPEN_EXISTING, 0, nullptr);
        }
        if (g_ds == INVALID_HANDLE_VALUE) return;
        if (!DiscordSend(0, "{\"v\":1,\"client_id\":\"" + JsonEscape(id) + "\"}")) { DiscordClose(); return; }
    }

    std::string activity = "null";
    if (on) {
        std::string cover = GetJsonString(body, "cover");
        activity = "{\"type\":2,\"details\":\"" + JsonEscape(GetJsonString(body, "details")) +
                   "\",\"state\":\"" + JsonEscape(GetJsonString(body, "state")) + "\"";
        if (!cover.empty()) activity += ",\"assets\":{\"large_image\":\"" + JsonEscape(cover) + "\"}";
        activity += "}";
    }
    // Одинаковый статус повторно отправляем только чтобы заметить перезапуск Discord
    static DWORD sentAt = 0;
    if (activity == g_dsLast && GetTickCount() - sentAt < 30000) return;
    std::string msg = "{\"cmd\":\"SET_ACTIVITY\",\"args\":{\"pid\":" + std::to_string(GetCurrentProcessId()) +
                      ",\"activity\":" + activity + "},\"nonce\":\"" + std::to_string(GetTickCount()) + "\"}";
    if (DiscordSend(1, msg)) { g_dsLast = activity; sentAt = GetTickCount(); }
    else DiscordClose();
}

// ---------- Обновления ----------
// Адрес зашит в DLL: запрос из браузера не может подменить источник
static const char* RELEASE_API = "https://api.github.com/repos/gycodd/sptweak/releases/latest";

static DWORD WINAPI UpdateCheckThread(LPVOID) {
    while (true) {
        IStream* s = nullptr;
        if (SUCCEEDED(URLOpenBlockingStreamA(nullptr, RELEASE_API, &s, 0, nullptr)) && s) {
            std::string json;
            char buf[4096];
            ULONG n = 0;
            while (json.size() < 200000 && SUCCEEDED(s->Read(buf, sizeof(buf), &n)) && n) json.append(buf, n);
            s->Release();
            std::string tag = GetJsonString(json, "tag_name");
            if (!tag.empty()) {
                EnterCriticalSection(&g_osdCs);
                g_latest = tag;
                LeaveCriticalSection(&g_osdCs);
            }
        }
        Sleep(6 * 60 * 60 * 1000);
    }
    return 0;
}

static bool StartUpdater() {
    char path[MAX_PATH] = {};
    if (!GetModuleFileNameA(g_module, path, MAX_PATH)) return false;
    std::string root = path;                          // ...\bin\sptweak.dll
    for (int i = 0; i < 2; ++i) root = root.substr(0, root.find_last_of('\\'));
    std::string cmd = "powershell -NoProfile -ExecutionPolicy Bypass -File \"" + root + "\\scripts\\update.ps1\"";
    std::vector<char> line(cmd.begin(), cmd.end());
    line.push_back(0);
    STARTUPINFOA si{};
    si.cb = sizeof(si);
    PROCESS_INFORMATION pi{};
    if (!CreateProcessA(nullptr, line.data(), nullptr, nullptr, FALSE, CREATE_NEW_CONSOLE, nullptr, nullptr, &si, &pi))
        return false;
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return true;
}

static DWORD WINAPI HttpThread(LPVOID) {
    char logbuf[160];
    sprintf_s(logbuf, "HttpThread started in PID %lu", GetCurrentProcessId());
    Log(logbuf);

    WSADATA wsa;
    WSAStartup(MAKEWORD(2, 2), &wsa);

    int retryCount = 0;

    while (true) {
        SOCKET srv = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
        if (srv == INVALID_SOCKET) { Sleep(3000); continue; }

        int opt = 1;
        setsockopt(srv, SOL_SOCKET, SO_REUSEADDR, (char*)&opt, sizeof(opt));

        sockaddr_in addr{};
        addr.sin_family = AF_INET;
        addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
        addr.sin_port = htons(28766);

        if (bind(srv, (sockaddr*)&addr, sizeof(addr)) == SOCKET_ERROR) {
            closesocket(srv);
            if (retryCount < 10) {
                sprintf_s(logbuf, "bind failed in PID %lu (err %d), retrying...", GetCurrentProcessId(), WSAGetLastError());
                Log(logbuf);
            }
            retryCount++;
            Sleep(3000);
            continue;
        }

        if (listen(srv, 8) == SOCKET_ERROR) {
            closesocket(srv);
            Sleep(3000);
            continue;
        }

        sprintf_s(logbuf, "HTTP server listening on 127.0.0.1:28766 (PID %lu)", GetCurrentProcessId());
        Log(logbuf);

        static bool checking = false;
        if (!checking) { checking = true; CreateThread(nullptr, 0, UpdateCheckThread, nullptr, 0, nullptr); }

        bool serverAlive = true;
        while (serverAlive) {
            SOCKET cl = accept(srv, nullptr, nullptr);
            if (cl == INVALID_SOCKET) {
                if (WSAGetLastError() == WSAEINTR) {
                    serverAlive = false;
                } else {
                    Sleep(100);
                }
                continue;
            }

            std::string req;
            char buf[4096];
            int contentLen = -1;
            size_t headerEnd = std::string::npos;

            while (true) {
                int n = recv(cl, buf, sizeof(buf), 0);
                if (n <= 0) break;
                req.append(buf, n);

                if (headerEnd == std::string::npos) {
                    headerEnd = req.find("\r\n\r\n");
                    if (headerEnd != std::string::npos) {
                        std::string headers = req.substr(0, headerEnd);
                        size_t clPos = headers.find("Content-Length:");
                        if (clPos != std::string::npos) {
                            contentLen = atoi(headers.c_str() + clPos + 15);
                        }
                    }
                }

                if (headerEnd != std::string::npos) {
                    size_t bodyLen = req.size() - (headerEnd + 4);
                    if (contentLen < 0 || bodyLen >= (size_t)contentLen) break;
                }
                if (req.size() > 1024 * 1024) break;
            }

            std::string body;
            if (headerEnd != std::string::npos) {
                body = req.substr(headerEnd + 4);
            }

            if (req.find("GET /status") == 0) {
                // просто ответ
            } else if (req.find("POST /trim") == 0) {
                TrimAllSpotify();
            } else if (req.find("POST /hotkeys") == 0) {
                bool changed = false;
                EnterCriticalSection(&g_osdCs);
                for (int i = 0; i < 4; ++i) {
                    std::string v = GetJsonString(body, "k" + std::to_string(i));
                    if (v != g_keys[i]) { g_keys[i] = v; changed = true; }
                }
                LeaveCriticalSection(&g_osdCs);
                if (changed && g_osdHwnd) {
                    DWORD_PTR r = 0;
                    SendMessageTimeoutW(g_osdHwnd, WM_APP_HOTKEYS, 0, 0, SMTO_ABORTIFHUNG, 1000, &r);
                }
            } else if (req.find("POST /game") == 0) {
                UpdateGameMode(body);
            } else if (req.find("POST /discord") == 0) {
                DiscordUpdate(body);
            } else if (req.find("POST /osd") == 0) {
                std::string sTitle = GetJsonString(body, "title");
                std::string sArtist = GetJsonString(body, "artist");
                std::string sAccent = GetJsonString(body, "accent");
                std::string sImage = GetJsonString(body, "image");

                std::wstring wTitle = Utf8ToWide(sTitle);
                std::wstring wArtist = Utf8ToWide(sArtist);
                COLORREF accent = HexToColor(sAccent, RGB(30, 215, 96));

                Bitmap* newCover = nullptr;
                if (!sImage.empty()) {
                    newCover = DecodeBase64ToBitmap(sImage);
                }

                EnterCriticalSection(&g_osdCs);
                g_osdTitle = wTitle;
                g_osdArtist = wArtist;
                g_osdAccent = accent;
                std::string sCorner = GetJsonString(body, "corner");
                if (!sCorner.empty()) g_osdCorner = sCorner;
                double sec = atof(GetJsonString(body, "seconds").c_str());
                if (sec >= 1 && sec <= 30) g_osdDuration = (DWORD)(sec * 1000);
                int op = atoi(GetJsonString(body, "opacity").c_str());
                if (op >= 20 && op <= 100) g_osdOpacity = op;
                if (newCover) {
                    if (g_osdCover) { delete g_osdCover; g_osdCover = nullptr; }
                    g_osdCover = newCover;
                } else if (sImage.empty()) {
                    if (g_osdCover) { delete g_osdCover; g_osdCover = nullptr; }
                }
                LeaveCriticalSection(&g_osdCs);

                std::string fg = ForegroundExe();
                bool inGame = IsGameFolder(fg) || IsFullscreenNow();
                char line[700];
                snprintf(line, sizeof(line), "OSD: gameMode=%d hide=%d inGame=%d window=%s",
                         (int)g_gameOn, (int)g_gameHideOsd, (int)inGame, fg.c_str());
                Log(line);
                if (g_osdHwnd && !(g_gameOn && g_gameHideOsd && inGame)) PostMessageW(g_osdHwnd, WM_APP_OSD_UPDATE, 0, 0);
            }

            const char* resp =
                "HTTP/1.1 200 OK\r\n"
                "Access-Control-Allow-Origin: *\r\n"
                "Access-Control-Allow-Headers: Content-Type\r\n"
                "Content-Length: 2\r\n\r\nOK";
            std::string out = resp;
            if (req.find("POST /version") == 0) {
                EnterCriticalSection(&g_osdCs);
                std::string tag = g_latest;
                LeaveCriticalSection(&g_osdCs);
                out = "HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: " +
                      std::to_string(tag.size()) + "\r\n\r\n" + tag;
            }
            // запускать обновление может только интерфейс Spotify, не посторонний сайт
            if (req.find("POST /update") == 0 &&
                req.substr(0, headerEnd + 2).find("Origin: https://xpui.app.spotify.com\r\n") != std::string::npos)
                StartUpdater();
            if (req.find("POST /game") == 0 && g_gaming) out.replace(out.size() - 2, 2, "G1");
            if (req.find("POST /hotkeys") == 0) {
                out[out.size() - 2] = 'H';
                out[out.size() - 1] = (char)('0' + g_keysFailed);
            }
            send(cl, out.c_str(), (int)out.size(), 0);
            closesocket(cl);
        }

        closesocket(srv);
        Sleep(3000);
    }
    return 0;
}

BOOL APIENTRY DllMain(HMODULE hModule, DWORD reason, LPVOID) {
    if (reason == DLL_PROCESS_ATTACH) {
        DisableThreadLibraryCalls(hModule);
        InitializeCriticalSection(&g_osdCs);
        g_module = hModule;
        char buf[64];
        sprintf_s(buf, "sptweak.dll loaded (PID %lu)", GetCurrentProcessId());
        Log(buf);
        CreateThread(nullptr, 0, HttpThread, nullptr, 0, nullptr);
        CreateThread(nullptr, 0, OsdThread, nullptr, 0, nullptr);
    }
    return TRUE;
}