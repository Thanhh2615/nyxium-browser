#include <cmath>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <optional>
#include <string>
#include <thread>

#include "nyxium_core/base/crypto_codec.h"
#include "nyxium_core/base/nyxium_switches.h"
#include "nyxium_core/base/scoped_storage.h"
#include "nyxium_core/net/http_job_hooks.h"
#include "nyxium_core/net/rotating_proxy_service.h"
#include "nyxium_core/net/ssrf_guard.h"
#include "nyxium_core/net/tls_ja4_h2.h"
#include "nyxium_core/net/webrtc_socks5_bridge.h"
#include "nyxium_core/fingerprint/audio_clientrects_preset.h"
#include "nyxium_core/fingerprint/canvas_gpu_variation.h"
#include "nyxium_core/fingerprint/fonts_navigator_coherent.h"
#include "nyxium_core/fingerprint/stock_cost_parity.h"
#include "nyxium_core/isolation/isolated_automation_controller.h"
#include "nyxium_core/isolation/one_shot_setter_registry.h"
#include "nyxium_core/isolation/v8_reflection_cloak.h"
#include "nyxium_core/platform/policy_switches.h"
#include "nyxium_core/platform/win_device_identity.h"
#include "NyxiumCoreCBridge.h"

#define NYX_VERIFY(cond)                                                          \
  do {                                                                            \
    if (!(cond)) {                                                                \
      std::cerr << "[nyxium_cpp_tests] ASSERTION FAILED at " << __FILE__ << ":"  \
                << __LINE__ << ": " #cond << "\n";                                \
      std::exit(1);                                                               \
    }                                                                             \
  } while (false)

namespace {

void TestCryptoCodecAndSwitches() {
  const std::string line = "nyxium.url.custom:https://example.com:8443/path";
  const std::string enc = nyxium::base::EncodeConfigLine(line);
  const auto dec = nyxium::base::DecodeConfigLine(enc);
  NYX_VERIFY(dec.has_value() && *dec == line);

  const std::string short_enc = nyxium::base::EncodeConfigLine("a:1");
  NYX_VERIFY(short_enc == "613a31");
  NYX_VERIFY(nyxium::base::DecodeConfigLine(short_enc) == std::optional<std::string>("a:1"));

  NYX_VERIFY(nyxium::base::ToLowerAscii("NyxIUM") == "nyxium");
  NYX_VERIFY(nyxium::base::TrimAscii(" \t ok \n ") == "ok");
  NYX_VERIFY(nyxium::base::ClampInt64ToInt(999999LL, 0, 65535) == 65535);
  NYX_VERIFY(nyxium::base::Base64Encode("user:pass") == "dXNlcjpwYXNz");
  NYX_VERIFY(nyxium::base::Sha1Base64("abc") == "qZk+NkcGgWq6PiVxeFDCbJzQ2J0=");

  // ParseFlatJsonObject rejects unclosed objects / truncated quotes and preserves null keys.
  NYX_VERIFY(nyxium::base::ParseFlatJsonObject(R"({"nyx.a":"1")").empty());
  NYX_VERIFY(nyxium::base::ParseFlatJsonObject(R"({"nyx.a":"1","nyx.b":"unclosed)").empty());
  const auto null_obj = nyxium::base::ParseFlatJsonObject(R"({"ok":false,"error":null})");
  NYX_VERIFY(null_obj.find("error") != null_obj.end());
  NYX_VERIFY(null_obj.at("ok") == "false");

  const auto sw = nyxium::base::GetAllNyxiumSwitches();
  NYX_VERIFY(sw.size() >= 36U);
  NYX_VERIFY(nyxium::base::kSwitchIpcPort == "nyx-ipc-port");
  NYX_VERIFY(nyxium::base::kSwitchClosedLoopbackPorts == "nyx-closed-loopback-ports");
}

void TestScopedProfileStorageIsolationAndWorkerMirror() {
  nyxium::base::ScopedProfileStorage storage;
  const nyxium::base::ContextScope prof_a1{"profA", 1U, false};
  const nyxium::base::ContextScope prof_a2{"profA", 2U, false};
  const nyxium::base::ContextScope prof_b1{"profB", 1U, false};

  // Unauthorized cross-profile / cross-context write must fail cleanly.
  NYX_VERIFY(!storage.Set(prof_a1, "profB", 1U, "chrome.timezone", "Europe/Paris"));
  NYX_VERIFY(!storage.Set(prof_a1, "profA", 2U, "chrome.timezone", "Europe/Paris"));

  // Authorized context write & parent '*' write succeed without bleeding across contexts.
  NYX_VERIFY(storage.Set(prof_a1, "*", 0U, "chrome.timezone", "America/New_York"));
  NYX_VERIFY(storage.Set(prof_a2, "profA", 2U, "chrome.timezone", "Asia/Tokyo"));
  NYX_VERIFY(storage.Set(prof_b1, "profB", 1U, "chrome.timezone", "Europe/Berlin"));

  NYX_VERIFY(storage.GetString(prof_a1, "chrome.timezone") == "America/New_York");
  NYX_VERIFY(storage.GetString(prof_a2, "chrome.timezone") == "Asia/Tokyo");
  NYX_VERIFY(storage.GetString(prof_b1, "chrome.timezone") == "Europe/Berlin");
  // Unset fallback to context 0 must NEVER leak profA or profB overrides.
  NYX_VERIFY(storage.GetString(nyxium::base::ContextScope{"unconfigured", 0U, false},
                               "chrome.timezone", "UTC") == "UTC");

  // Worker cold-start & atomic generation memo invalidation.
  const uint64_t g0 = storage.Generation();
  std::string worker_read_1;
  std::thread t1([&]() {
    storage.EnsureMirrorInitialized();
    worker_read_1 = storage.GetString(nyxium::base::ContextScope{"profA", 1U, true},
                                      "chrome.timezone");
  });
  t1.join();
  NYX_VERIFY(worker_read_1 == "America/New_York");

  NYX_VERIFY(storage.Set(prof_a1, "profA", 1U, "chrome.timezone", "America/Chicago"));
  NYX_VERIFY(storage.Generation() > g0);

  std::string worker_read_2;
  std::thread t2([&]() {
    storage.EnsureMirrorInitialized();
    const nyxium::base::ContextScope wctx{"profA", 1U, true};
    (void)storage.GetString(wctx, "chrome.timezone");
    worker_read_2 = storage.GetString(wctx, "chrome.timezone");
  });
  t2.join();
  NYX_VERIFY(worker_read_2 == "America/Chicago");

  // Disk load + IPC token authentication test.
  const std::filesystem::path tmp =
      std::filesystem::temp_directory_path() / "nyxium_task1_profile_test";
  std::filesystem::remove_all(tmp);
  std::filesystem::create_directories(tmp);
  {
    std::ofstream cfg(tmp / "config.nyx", std::ios::binary);
    cfg << nyxium::base::EncodeConfigLine("nyx.canvas.mode:natural-variation") << "\n";
    cfg << nyxium::base::EncodeConfigLine("nyx.network.port_cap:8443") << "\n";
  }

  // Unauthenticated / short-token / malformed-reply IPC exchanges rejected cleanly.
  const std::string valid_ipc_tok = "expected-secret-token-32-bytes-ok!";
  const auto unauth_ipc = [&](int, std::string_view req, int) -> std::optional<std::string> {
    if (req.find("bad-token") == std::string_view::npos) {
      return std::nullopt;
    }
    return R"({"token":"expected-secret-token-32-bytes-ok!","entries":{"nyx.canvas.mode":"optin-noise"}})";
  };
  const auto res_bad = storage.LoadProfileFromDirectory(
      prof_a1, tmp.string(), valid_ipc_tok, unauth_ipc, 45200);
  NYX_VERIFY(!res_bad.loaded_from_ipc);
  NYX_VERIFY(res_bad.loaded_from_disk == 2U);
  NYX_VERIFY(storage.GetString(prof_a1, "nyx.canvas.mode") == "natural-variation");
  NYX_VERIFY(storage.GetInt64(prof_a1, "nyx.network.port_cap") == 8443);

  bool short_tok_called = false;
  const auto res_short = storage.LoadProfileFromDirectory(
      prof_a1, tmp.string(), "short-ipc-token",
      [&](int, std::string_view, int) -> std::optional<std::string> {
        short_tok_called = true;
        return R"({"nyx.canvas.mode":"pwned"})";
      },
      45200);
  NYX_VERIFY(!short_tok_called && !res_short.loaded_from_ipc);

  const auto res_err_null = storage.LoadProfileFromDirectory(
      prof_a1, tmp.string(), valid_ipc_tok,
      [](int, std::string_view, int) -> std::optional<std::string> {
        return R"({"ok":false,"error":null})";
      },
      45200);
  NYX_VERIFY(!res_err_null.loaded_from_ipc);

  const auto res_trunc = storage.LoadProfileFromDirectory(
      prof_a1, tmp.string(), valid_ipc_tok,
      [](int, std::string_view, int) -> std::optional<std::string> {
        return R"({"nyx.canvas.mode":"truncated)";
      },
      45200);
  NYX_VERIFY(!res_trunc.loaded_from_ipc);

  std::string captured_escaped_req;
  const auto esc_ipc = [&](int, std::string_view req, int) -> std::optional<std::string> {
    captured_escaped_req = std::string(req);
    return R"({"nyx.canvas.mode":"ipc-override","nyx.flag.enabled":"true"})";
  };
  const std::string ctrl_token = "tok-32bytes-with\n\r\t\"\\controls-ok!";
  const auto res_ok = storage.LoadProfileFromDirectory(
      prof_a1, tmp.string(), ctrl_token, esc_ipc, 45200);
  NYX_VERIFY(res_ok.loaded_from_ipc);
  NYX_VERIFY(captured_escaped_req.find("\\n") != std::string::npos);
  NYX_VERIFY(captured_escaped_req.find("\\r") != std::string::npos);
  NYX_VERIFY(captured_escaped_req.find("\\t") != std::string::npos);
  NYX_VERIFY(!nyxium::base::ParseFlatJsonObject(captured_escaped_req).empty());
  NYX_VERIFY(storage.GetString(prof_a1, "nyx.canvas.mode") == "ipc-override");
  NYX_VERIFY(storage.GetBool(prof_a1, "nyx.flag.enabled") == true);

  std::filesystem::remove_all(tmp);
}

void TestSsrfTlsHttpWebRtcAndRotatingProxy() {
  // 1. Deep IPv4/IPv6 recursive SSRF guard checks.
  NYX_VERIFY(nyxium::net::IsForbiddenIp("127.0.0.42"));
  NYX_VERIFY(nyxium::net::IsForbiddenIp("10.1.2.3"));
  NYX_VERIFY(nyxium::net::IsForbiddenIp("169.254.169.254"));
  NYX_VERIFY(nyxium::net::IsForbiddenIp("100.64.5.1"));
  NYX_VERIFY(nyxium::net::IsForbiddenIp("198.18.0.5"));
  NYX_VERIFY(nyxium::net::IsForbiddenIp("0x7f000001"));
  NYX_VERIFY(nyxium::net::IsForbiddenIp("0177.0.0.1"));
  NYX_VERIFY(nyxium::net::IsForbiddenIp("2130706433"));
  NYX_VERIFY(nyxium::net::IsForbiddenIp("::1"));
  NYX_VERIFY(nyxium::net::IsForbiddenIp("[::ffff:10.0.0.1]"));
  NYX_VERIFY(nyxium::net::IsForbiddenIp("2002:7f00:0001::1"));  // 6to4 -> 127.0.0.1
  NYX_VERIFY(nyxium::net::IsForbiddenIp("2001:0:4136:e378:8000:63bf:80ff:fffe"));  // Teredo client 127.0.0.1
  NYX_VERIFY(nyxium::net::IsForbiddenIp("64:ff9b::127.0.0.1"));  // NAT64
  NYX_VERIFY(nyxium::net::IsForbiddenIp("0100::1"));  // Discard 0100::/64
  NYX_VERIFY(nyxium::net::IsForbiddenIp("3fff::1"));  // Reserved doc 3fff::/20
  NYX_VERIFY(nyxium::net::IsForbiddenIp("127.0.0.1."));  // Trailing dot
  NYX_VERIFY(nyxium::net::IsForbiddenIp("127.0.0.1.:8080"));  // Trailing dot before :port
  NYX_VERIFY(nyxium::net::IsForbiddenIp("[::ffff:0177.0.0.1]"));  // Octal inside IPv4-mapped IPv6
  NYX_VERIFY(nyxium::net::IsForbiddenIp("198.51.100.88"));  // TEST-NET-2 blocked
  NYX_VERIFY(nyxium::net::IsForbiddenIp("2001:db8::1"));  // RFC3849 blocked
  NYX_VERIFY(!nyxium::net::IsForbiddenIp("[::1]junk"));  // Trailing junk after ] rejected
  NYX_VERIFY(!nyxium::net::IsForbiddenIp("1.1.1.1"));
  NYX_VERIFY(!nyxium::net::IsForbiddenIp("93.184.216.34"));
  NYX_VERIFY(!nyxium::net::IsForbiddenIp("2606:4700:4700::1111"));

  nyxium::net::UrlPolicyOptions priv_deny;
  priv_deny.allow_private_network = false;
  NYX_VERIFY(!nyxium::net::ValidateDestinationUrl("http://[::ffff:127.0.0.1]:8080/admin", priv_deny).allowed);
  NYX_VERIFY(!nyxium::net::ValidateDestinationUrl("http://[::ffff:0177.0.0.1]:8080/admin", priv_deny).allowed);
  NYX_VERIFY(!nyxium::net::ValidateDestinationUrl("http://127.\t0.0.1/admin", priv_deny).allowed);
  NYX_VERIFY(!nyxium::net::ValidateDestinationUrl("http://127.0.0.\r\n1/admin", priv_deny).allowed);
  NYX_VERIFY(!nyxium::net::ValidateDestinationUrl("http://127.0.0.1\\@public.test/", priv_deny).allowed);
  NYX_VERIFY(nyxium::net::ExtractHostAndPortFromUrl("http://127.0.0.1\\@public.test/").first == "127.0.0.1");
  NYX_VERIFY(!nyxium::net::ValidateDestinationUrl("http://[::1/admin", priv_deny).allowed);
  NYX_VERIFY(!nyxium::net::ValidateDestinationUrl("http://[::1]junk/admin", priv_deny).allowed);
  NYX_VERIFY(!nyxium::net::ValidateDestinationUrl("http://localhost.:8080/admin", priv_deny).allowed);
  NYX_VERIFY(!nyxium::net::ValidateDestinationUrl("file:///C:/Windows/win.ini", priv_deny).allowed);
  const auto empty_dns_decision = nyxium::net::ValidateDestinationUrl(
      "https://empty-dns.example/path", priv_deny,
      [](std::string_view) -> std::vector<std::string> { return {}; });
  NYX_VERIFY(!empty_dns_decision.allowed && empty_dns_decision.reason == "ssrf_dns_lookup_empty");
  NYX_VERIFY(nyxium::net::ValidateDestinationUrl("https://example.com/path", priv_deny).allowed);

  // 2. Scoped Transport + HttpJobHooks (SSRF redirect block, #frag?query, [::1], Google SHA1).
  nyxium::base::ScopedProfileStorage storage;
  const nyxium::base::ContextScope ctx{"profNet", 3U, false};
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "nyx.navigator.os.platform_os", "Linux"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "nyx.ssl.random_number", "-9"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "nyx.header.mode", "custom-keep"));

  const auto tr = nyxium::net::ResolveCoherentTransportProfile(storage, ctx, "macOS", "Safari");
  NYX_VERIFY(tr.tls.profile_name == "safari");
  NYX_VERIFY(tr.h2.profile_name == "safari");
  NYX_VERIFY(!tr.tls.randomize_key_share_or_random);

  NYX_VERIFY(storage.Set(ctx, "*", 0U, "nyx.url.domain_redirect",
                         "evil.example=>http://[::ffff:127.0.0.1]/secret"));
  const auto dns_ok = [](std::string_view) -> std::vector<std::string> {
    return {"93.184.216.34"};
  };
  nyxium::net::HttpRequestEnvelope redir_req;
  redir_req.url = "https://evil.example/start";
  const auto redir_res = nyxium::net::ProcessOutgoingHttpRequest(storage, ctx, redir_req, dns_ok);
  NYX_VERIFY(redir_res.blocked);

  // URL fragment-before-query edge & bracketed IPv6 extraction with allow_private_network.
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "nyx.url_parameters.add", "v=154"));
  nyxium::net::HttpRequestEnvelope frag_req;
  frag_req.url = "https://[::1]:8443/app#section?ignored=1";
  nyxium::net::UrlPolicyOptions priv_allow;
  priv_allow.allow_private_network = true;
  const auto frag_res =
      nyxium::net::ProcessOutgoingHttpRequest(storage, ctx, frag_req, nullptr, priv_allow);
  NYX_VERIFY(!frag_res.blocked);
  NYX_VERIFY(frag_res.request.url == "https://[::1]:8443/app?v=154#section?ignored=1");

  nyxium::net::HttpRequestEnvelope goog_req;
  goog_req.url = "https://accounts.google.com/ServiceLogin";
  goog_req.user_agent = "Mozilla/5.0 (X11; Linux x86_64) Chrome/154.0.0.0";
  const auto goog_res = nyxium::net::ProcessOutgoingHttpRequest(storage, ctx, goog_req, dns_ok);
  NYX_VERIFY(!goog_res.blocked);
  const std::string expected_sig = nyxium::base::Sha1Base64(
      "nyxium-linux-validation-salt-v1" + goog_req.user_agent);
  bool saw_sig = false;
  for (const auto& [k, v] : goog_res.request.headers) {
    if (k == "X-Browser-Validation" && v == expected_sig) saw_sig = true;
  }
  NYX_VERIFY(saw_sig);

  // 3. WebRtcSocks5Bridge per-context isolation, LAN blocking, IPv6 FQDN ATYP=3 & context OS ports.
  nyxium::net::WebRtcSocks5Bridge rtc;
  const nyxium::base::ContextScope ctx_win{"profWin", 1U, false};
  const nyxium::base::ContextScope ctx_lin{"profLin", 2U, false};
  NYX_VERIFY(storage.Set(ctx_win, "*", 0U, "nyx.navigator.os.platform_os", "Windows"));
  NYX_VERIFY(storage.Set(ctx_lin, "*", 0U, "nyx.navigator.os.platform_os", "Linux"));

  rtc.SetContextProxied(ctx_lin, true);
  NYX_VERIFY(rtc.IsContextProxied(ctx_lin));
  NYX_VERIFY(!rtc.StaysOnHost("192.168.1.10"));
  NYX_VERIFY(rtc.StaysOnHost("127.0.0.1"));
  NYX_VERIFY(rtc.StaysOnHost("::1"));
  NYX_VERIFY(rtc.StaysOnHost("[::1]"));
  NYX_VERIFY(rtc.StaysOnHost("93.184.216.34"));
  NYX_VERIFY(!rtc.StaysOnHost("localhost."));
  NYX_VERIFY(!rtc.StaysOnHost("sub.localhost"));
  NYX_VERIFY(!rtc.StaysOnHost("evil.example"));
  NYX_VERIFY(rtc.ValidateSocks5UdpSend("2606:4700:4700::1111", "stun3.l.google.com", true));
  NYX_VERIFY(!rtc.ValidateSocks5UdpSend("2606:4700:4700::1111", "sub.localhost", true));
  NYX_VERIFY(!rtc.ValidateSocks5UdpSend("2606:4700:4700::1111", "localhost.", true));
  NYX_VERIFY(!rtc.ValidateSocks5UdpSend("2606:4700:4700::1111", "localhost.localdomain", true));

  rtc.RegisterProxiedMdns(ctx_win, "a.local", "93.184.216.34");
  rtc.RegisterProxiedMdns(ctx_lin, "a.local", "1.1.1.1");
  NYX_VERIFY(rtc.ResolveProxiedMdns(ctx_win, "a.local") == std::optional<std::string>("93.184.216.34"));
  NYX_VERIFY(rtc.ResolveProxiedMdns(ctx_lin, "a.local") == std::optional<std::string>("1.1.1.1"));
  const auto [min_lin, max_lin] = rtc.GetEphemeralPortRange(storage, ctx_lin);
  NYX_VERIFY(min_lin == 32768 && max_lin == 60999);
  rtc.SetContextProxied(ctx_lin, false);
  NYX_VERIFY(!rtc.IsContextProxied(ctx_lin));

  // 4. RotatingProxyService SSRF check, HTTPS-only GeoIP, validation, Phase-2 backoff & preserving header.mode.
  int probe_phase = 0;
  std::vector<std::string> requested_geo_urls;
  nyxium::net::RotatingProxyService rproxy(storage, ctx, "",
                                           [&](std::string_view url) -> std::optional<std::string> {
                                             if (probe_phase == 0) return std::nullopt;
                                             if (url.find("ipify") != std::string_view::npos) {
                                               return "93.184.216.88";
                                             }
                                             if (url.find("icanhazip") != std::string_view::npos) {
                                               return std::nullopt;
                                             }
                                             requested_geo_urls.emplace_back(url);
                                             if (probe_phase == 1) return std::nullopt;
                                             return R"({"countryCode":"JP","timezone":"Asia/Tokyo","lat":"35.6","lon":"139.6"})";
                                           });
  for (int i = 0; i < 4; ++i) rproxy.PollOnce();
  NYX_VERIFY(rproxy.IsCircuitBreakerOpen() && rproxy.CurrentIntervalSeconds() == 60);
  probe_phase = 1;
  for (int i = 0; i < 4; ++i) rproxy.PollOnce();
  NYX_VERIFY(!rproxy.IsCircuitBreakerOpen() && rproxy.Phase2Failures() == 4 &&
             rproxy.CurrentIntervalSeconds() == 30);
  for (const auto& u : requested_geo_urls) {
    NYX_VERIFY(u.starts_with("https://"));
    NYX_VERIFY(u.find("ip-api.com") == std::string::npos);
  }
  probe_phase = 2;
  NYX_VERIFY(rproxy.PollOnce() == "updated:93.184.216.88");
  NYX_VERIFY(storage.GetString(ctx, "chrome.timezone") == "Asia/Tokyo");
  NYX_VERIFY(storage.GetString(ctx, "nyx.header.mode") == "custom-keep");

  // Invalid GeoIP country_code or timezone must be rejected before persistence.
  NYX_VERIFY(!nyxium::net::RotatingProxyService::ParseGeoIpJson(
                  "93.184.216.88", R"({"countryCode":"JPN","timezone":"Asia/Tokyo"})").ok);
  NYX_VERIFY(!nyxium::net::RotatingProxyService::ParseGeoIpJson(
                  "93.184.216.88", R"({"countryCode":"1A","timezone":"Asia/Tokyo"})").ok);
  NYX_VERIFY(!nyxium::net::RotatingProxyService::ParseGeoIpJson(
                  "93.184.216.88", R"({"countryCode":"JP","timezone":"UTC"})").ok);
  NYX_VERIFY(!nyxium::net::RotatingProxyService::ParseGeoIpJson(
                  "93.184.216.88", R"({"countryCode":"JP","timezone":"Asia/Tokyo\nbad:1"})").ok);

  // Switch `=false` handling in ssrf_guard.cc (IsSwitchTrueOrPresent).
  nyxium::base::ScopedProfileStorage sw_storage;
  const nyxium::base::ContextScope sw_ctx{"profSw", 1U, false};
  sw_storage.SetSwitch(nyxium::base::kSwitchAkamaiBypassDns, "false");
  sw_storage.SetSwitch(nyxium::base::kSwitchQuicOverSocks5, "false");
  sw_storage.SetSwitch(nyxium::base::kSwitchMaxTimeCookie, "false");
  sw_storage.SetSwitch(nyxium::base::kSwitchPortProtect, "false");
  NYX_VERIFY(!nyxium::net::ResolveDnsPlan(sw_storage, sw_ctx).akamai_bypass_enabled);
  NYX_VERIFY(!nyxium::net::ResolveProxyConfig(sw_storage, sw_ctx).quic_over_socks5);
  NYX_VERIFY(nyxium::net::ClampCookieMaxAgeSeconds(sw_storage, sw_ctx, 99999999LL) == 99999999LL);
  NYX_VERIFY(!nyxium::net::IsPortBlockedByPortProtect(sw_storage, sw_ctx, "127.0.0.1", 80));
}

void TestStockCostParityAndZeroNoiseFingerprint() {
  using namespace nyxium::base;
  using namespace nyxium::fp;

  // 1. StockCostParity: stock called first, detached returns stock, attached memoizes per generation.
  ScopedProfileStorage storage;
  const ContextScope ctx{"profFp", 1U, false};
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "nyx.navigator.hardware_concurrency", "12"));

  ParityMemoTable memo;
  int stock_calls = 0;
  int spoof_calls = 0;

  ExecutionContext detached{ctx, false, true};
  const int v_detached = ResolveWithStockCostParity<int>(
      detached, storage, memo, "hwc",
      [&]() {
        ++stock_calls;
        return 4;
      },
      [&](int) {
        ++spoof_calls;
        return 12;
      });
  NYX_VERIFY(stock_calls == 1 && spoof_calls == 0 && v_detached == 4);

  ExecutionContext attached{ctx, true, true};
  const int v1 = ResolveWithStockCostParity<int>(
      attached, storage, memo, "hwc",
      [&]() {
        ++stock_calls;
        return 4;
      },
      [&](int) {
        ++spoof_calls;
        return 12;
      });
  const int v2 = ResolveWithStockCostParity<int>(
      attached, storage, memo, "hwc",
      [&]() {
        ++stock_calls;
        return 4;
      },
      [&](int) {
        ++spoof_calls;
        return 12;
      });
  NYX_VERIFY(stock_calls == 3 && spoof_calls == 1 && v1 == 12 && v2 == 12);

  // Generation bump invalidates memo entry cleanly.
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "nyx.navigator.hardware_concurrency", "16"));
  const int v3 = ResolveWithStockCostParity<int>(
      attached, storage, memo, "hwc",
      [&]() {
        ++stock_calls;
        return 4;
      },
      [&](int) {
        ++spoof_calls;
        return 16;
      });
  NYX_VERIFY(stock_calls == 4 && spoof_calls == 2 && v3 == 16);

  // CPU Math Parity differs deterministically across Intel/AMD vs ARM64.
  const double math_intel = ComputeParityMath(CpuMathArch::kIntel, "sin", 1.23456789);
  const double math_arm = ComputeParityMath(CpuMathArch::kArm64, "sin", 1.23456789);
  NYX_VERIFY(math_intel == ComputeParityMath(CpuMathArch::kIntel, "sin", 1.23456789));
  NYX_VERIFY(math_intel != math_arm);

  // 2. CanvasGpuVariation: Zero Pixel Noise by default, opt-in noise-pro/brave + square-transpose fix.
  NYX_VERIFY(ResolveNoiseStrategy(storage, ctx) == NoiseStrategy::kZeroPixelNoise);
  std::vector<uint8_t> raw(120 * 240 * 4, 128U);
  const auto zero_res = ProcessCanvasReadback(storage, ctx, 120, 240, raw, "seed-a");
  NYX_VERIFY(!zero_res.noise_applied && zero_res.modified_pixels == 0 && zero_res.rgba == raw);

  ScopedProfileStorage opt_storage;
  NYX_VERIFY(opt_storage.Set(ctx, "*", 0U, "nyx.canvas.noise_strategy", "noise-pro"));
  NYX_VERIFY(opt_storage.Set(ctx, "*", 0U, "nyx.canvas.factor", "1.0"));
  const auto pro_a = ProcessCanvasReadback(opt_storage, ctx, 120, 240, raw, "seed-a");
  const auto pro_b = ProcessCanvasReadback(opt_storage, ctx, 240, 120, raw, "seed-a");
  NYX_VERIFY(pro_a.noise_applied && pro_a.modified_pixels >= 5 && pro_a.modified_pixels <= 50);
  NYX_VERIFY(pro_a.rgba != pro_b.rgba);  // W+H square collision eliminated!

  NYX_VERIFY(opt_storage.Set(ctx, "*", 0U, "nyx.canvas.noise_strategy", "noise-brave"));
  const auto brave_res = ProcessCanvasReadback(opt_storage, ctx, 120, 240, raw, "seed-a");
  NYX_VERIFY(brave_res.noise_applied && brave_res.modified_pixels > 0);

  const auto gpu_win = ResolveGpuProfile(storage, ctx, "Windows");
  NYX_VERIFY(gpu_win.anchor_id == "windows-d3d11-intel-79dfeb5b4f99");
  NYX_VERIFY(gpu_win.webgl_params.size() == 74U);
  NYX_VERIFY(gpu_win.webgpu_limits.size() == 36U);

  ScopedProfileStorage gpu_false_storage;
  gpu_false_storage.SetSwitch(kSwitchGpuHost, "false");
  NYX_VERIFY(ResolveGpuProfile(gpu_false_storage, ctx, "Windows").anchor_id != "host");

  // 3. AudioClientRectsPreset: default zero noise + opt-in empty-seed idx 2 (193) + rect invariants.
  const auto audio_zero = ResolveAudioPreset(storage, ctx, "Windows", "");
  NYX_VERIFY(audio_zero.f32_channel_delta == 0.0);
  const auto audio_opt = ResolveAudioPreset(opt_storage, ctx, "Windows", "");
  const double expected_193 = 193.0 * 1.1920928955078125e-07;
  NYX_VERIFY(audio_opt.f32_channel_delta > expected_193 - 1e-12 &&
             audio_opt.f32_channel_delta < expected_193 + 1e-12);
  std::vector<float> audio_samples{0.5f, 1.0f};
  ApplyAudioBufferPostProcess(audio_opt, audio_samples);
  NYX_VERIFY(audio_samples[0] > 0.5f && audio_samples[1] <= 1.0f);

  const auto rect_zero = NormalizeClientRect(storage, ctx, 10.1234, 20.5678, 100.25, 40.75, 2.0, "btn");
  NYX_VERIFY(rect_zero.left == 10.1234 && rect_zero.top == 20.5678);
  NYX_VERIFY(rect_zero.right == rect_zero.left + rect_zero.width);
  NYX_VERIFY(rect_zero.bottom == rect_zero.top + rect_zero.height);
  const auto rect_opt = NormalizeClientRect(opt_storage, ctx, 10.1234, 20.5678, 100.25, 40.75, 1.0, "btn");
  const auto rect_opt_dpr2 = NormalizeClientRect(opt_storage, ctx, 10.1234, 20.5678, 100.25, 40.75, 2.0, "btn");
  NYX_VERIFY(rect_opt.left != 10.1234);
  NYX_VERIFY(rect_opt.left != rect_opt_dpr2.left);
  NYX_VERIFY(std::abs(rect_opt.left * 64.0 - std::round(rect_opt.left * 64.0)) < 1e-9);
  NYX_VERIFY(std::abs(rect_opt_dpr2.left * 128.0 - std::round(rect_opt_dpr2.left * 128.0)) < 1e-9);
  NYX_VERIFY(rect_opt.right == rect_opt.left + rect_opt.width);
  NYX_VERIFY(rect_opt.bottom == rect_opt.top + rect_opt.height);

  // 4. FontsNavigatorCoherent: TextBuckets weights & exclusion + FilterFontsPerContext + stripped UA-CH.
  const auto filtered_win = FilterFontsPerContext({"Segoe UI", "Ubuntu", "Menlo"}, "Windows");
  NYX_VERIFY(filtered_win.size() == 1U && filtered_win[0] == "Segoe UI");
  const auto win_b = SelectTextVariationBucket("Windows", 999U);
  NYX_VERIFY(win_b.has_value() && win_b->id != "windows-g22-c100");
  const auto lin_b = SelectTextVariationBucket("Linux", 12345U);
  NYX_VERIFY(lin_b.has_value() && lin_b->id.starts_with("linux-"));
  NYX_VERIFY(!SelectTextVariationBucket("macOS", 42U).has_value());

  const auto nav_win = ResolveNavigatorCoherentProfile(storage, ctx, "Windows");
  NYX_VERIFY(nav_win.platform == "Win32" && !nav_win.webdriver && nav_win.expose_client_hints);
  NYX_VERIFY(nav_win.hardware_concurrency == 16);
  const auto nav_ff = ResolveNavigatorCoherentProfile(
      storage, ctx, "Linux", "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0");
  NYX_VERIFY(!nav_ff.expose_client_hints && nav_ff.platform == "Linux x86_64");
}

void TestIsolationAndPlatformPolicyLayers() {
  using namespace nyxium::base;
  using namespace nyxium::iso;
  using namespace nyxium::plat;

  // 1. OneShotSetterRegistry: 14 setters, sealed by default, isolated per (profile_id, userContextId), deleted on end.
  NYX_VERIFY(GetAllSealedSetterNames().size() == 14U);
  ScopedProfileStorage storage;
  const ContextScope ctx1{"profIsoA", 10U, false};
  const ContextScope ctx1_other_profile{"profIsoB", 10U, false};
  const ContextScope ctx2{"profIsoA", 11U, false};
  OneShotSetterRegistry setters;
  NYX_VERIFY(setters.IsSealed(ctx1));
  NYX_VERIFY(!setters.IsExposedOnGlobal(ctx1, "setNavigatorPlatform"));
  NYX_VERIFY(!setters.InvokeSetter(storage, ctx1, "setNavigatorPlatform", "Win32"));

  const uint64_t turn_token = setters.BeginPrivilegedInitTurn(ctx1);
  NYX_VERIFY(turn_token != 0ULL);
  NYX_VERIFY(setters.BeginPrivilegedInitTurn(ctx1) == 0ULL);  // Overlapping init turn prevented!
  NYX_VERIFY(setters.IsTurnActive(ctx1, turn_token));
  NYX_VERIFY(!setters.IsTurnActive(ctx1, turn_token ^ 1ULL));
  NYX_VERIFY(!setters.IsSealed(ctx1));
  NYX_VERIFY(setters.IsSealed(ctx1_other_profile));  // Same userContextId on different profile stays sealed!
  NYX_VERIFY(setters.IsSealed(ctx2));
  NYX_VERIFY(setters.IsExposedOnGlobal(ctx1, "setNavigatorPlatform"));
  NYX_VERIFY(!setters.InvokeSetter(storage, ctx1, "setNavigatorPlatform", "Bad", turn_token ^ 1ULL));
  NYX_VERIFY(setters.InvokeSetter(storage, ctx1, "setNavigatorPlatform", "MacIntel", turn_token));
  NYX_VERIFY(!setters.IsExposedOnGlobal(ctx1, "setNavigatorPlatform"));
  // Marker written inside ScopedProfileStorage too:
  NYX_VERIFY(storage.GetBool(ctx1, "setter_setNavigatorPlatform_d_10").value_or(false));
  // Propagates to WebRTC, HttpJobHooks, and FontsNavigatorCoherent cleanly:
  NYX_VERIFY(setters.InvokeSetter(storage, ctx1, "setWebRTCIPv4", "93.184.216.1"));
  NYX_VERIFY(setters.InvokeSetter(
      storage, ctx1, "setNavigatorUserAgent",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"));
  NYX_VERIFY(setters.InvokeSetter(storage, ctx1, "setFontList", "SF Pro Text, Helvetica Neue"));
  NYX_VERIFY(setters.InvokeSetter(storage, ctx1, "setSpeechVoices", "Samantha, Alex"));

  nyxium::net::WebRtcSocks5Bridge rtc_iso;
  NYX_VERIFY(rtc_iso.EvaluatePeerConnection(storage, ctx1).spoofed_public_ip == "93.184.216.1");

  nyxium::net::HttpRequestEnvelope iso_http_req;
  iso_http_req.url = "https://accounts.google.com/ServiceLogin";
  iso_http_req.headers = {{"sec-ch-ua", "\"Chromium\";v=\"154\""}};
  const auto iso_http_res = nyxium::net::ProcessOutgoingHttpRequest(
      storage, ctx1, iso_http_req,
      [](std::string_view) -> std::vector<std::string> { return {"93.184.216.34"}; });
  NYX_VERIFY(!iso_http_res.blocked);
  const std::string expected_mac_sig = nyxium::base::Sha1Base64(
      "J8y6fWo9hzGnNImkEui7i/RyWO0=" +
      std::string("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"));
  bool saw_mac_sig = false;
  bool saw_ch_ua = false;
  for (const auto& [hk, hv] : iso_http_res.request.headers) {
    if (hk == "X-Browser-Validation" && hv == expected_mac_sig) saw_mac_sig = true;
    if (hk == "sec-ch-ua") saw_ch_ua = true;
  }
  NYX_VERIFY(saw_mac_sig && !saw_ch_ua);

  const auto coh_from_setter = nyxium::fp::ResolveNavigatorCoherentProfile(storage, ctx1, "macOS");
  NYX_VERIFY(coh_from_setter.platform == "MacIntel");
  NYX_VERIFY(coh_from_setter.allowed_fonts == (std::vector<std::string>{"SF Pro Text", "Helvetica Neue"}));
  NYX_VERIFY(coh_from_setter.speech_voices == (std::vector<std::string>{"Samantha", "Alex"}));

  // Rollback consumed_ if storage.SetBatch fails (e.g. empty profile_id).
  const ContextScope bad_ctx{"", 1U, false};
  const uint64_t bad_turn = setters.BeginPrivilegedInitTurn(bad_ctx);
  NYX_VERIFY(bad_turn != 0ULL);
  NYX_VERIFY(!setters.InvokeSetter(storage, bad_ctx, "setNavigatorPlatform", "Win32", bad_turn));
  NYX_VERIFY(!setters.IsConsumed(bad_ctx, "setNavigatorPlatform"));
  NYX_VERIFY(setters.EndPrivilegedInitTurn(bad_ctx, bad_turn));

  // Replay of same setter in same context must fail!
  NYX_VERIFY(!setters.InvokeSetter(storage, ctx1, "setNavigatorPlatform", "Linux x86_64"));
  NYX_VERIFY(storage.GetString(ctx1, "nyx.navigator.platform") == "MacIntel");

  NYX_VERIFY(setters.EndPrivilegedInitTurn(ctx1, turn_token));
  NYX_VERIFY(setters.IsSealed(ctx1));
  NYX_VERIFY(!setters.IsExposedOnGlobal(ctx1, "setWebGLVendor"));

  // 2. V8ReflectionCloak: native toString + stack frame stripping + Reflect.ownKeys sanitization + leak probe detection.
  V8ReflectionCloak cloak;
  cloak.RegisterNativeOverride("Navigator.prototype.webdriver", "get webdriver");
  NYX_VERIFY(cloak.FormatFunctionToString("Navigator.prototype.webdriver") ==
             "function get webdriver() { [native code] }");
  const auto clean_stack = cloak.SanitizeStackTrace(
      {"at nyxium::iso::SetPropertyNative (internal:1:2)",
       "at __pwInitScripts (utility:4:1)",
       "at renderApp (https://example.com/app.js:42:9)"});
  NYX_VERIFY(clean_stack.size() == 1U && clean_stack[0].find("app.js") != std::string::npos);
  const auto clean_keys = cloak.SanitizeOwnKeys({"location", "__playwright__binding__", "$cdc_asdjflasutopfhvcZLmcfl_", "Intl"});
  NYX_VERIFY(clean_keys.size() == 2U);
  NYX_VERIFY(cloak.IsInspectorOrSandboxLeakProbed("__playwright__binding__"));

  // 3. IsolatedAutomationController: constant-time bearer auth, Origin check, isolated world, finite coords & SSRF block.
  IsolatedAutomationController auto_ctrl("nyx-secret-bearer-token-32bytes!", {}, {"http://127.0.0.1:41234"});
  nyxium::iso::AutomationCommand bad_world{"Runtime.evaluate", "", "1+1", ExecutionWorld::kPageMain};
  NYX_VERIFY(auto_ctrl.AuthorizeAndDispatch("wrong-token", bad_world, nullptr, "http://127.0.0.1:41234").status_code == 401);
  NYX_VERIFY(auto_ctrl.AuthorizeAndDispatch("Bearer nyx-secret-bearer-token-32bytes!", bad_world, nullptr, "http://127.0.0.1:41234").status_code == 403);
  NYX_VERIFY(auto_ctrl.AuthorizeAndDispatch("Bearer nyx-secret-bearer-token-32bytes!", {"Runtime.evaluate", "", "1", ExecutionWorld::kIsolatedUtility}, nullptr, "https://evil.example").status_code == 403);
  nyxium::iso::AutomationCommand nan_click{"Input.dispatchMouseEvent", "", "", ExecutionWorld::kIsolatedUtility, true, std::numeric_limits<double>::quiet_NaN(), 10.0};
  NYX_VERIFY(auto_ctrl.AuthorizeAndDispatch("Bearer nyx-secret-bearer-token-32bytes!", nan_click, nullptr, "http://127.0.0.1:41234").status_code == 400);

  nyxium::iso::AutomationCommand ssrf_nav{"Page.navigate", "http://[::ffff:127.0.0.1]:8080/x", "",
                                          ExecutionWorld::kIsolatedUtility};
  NYX_VERIFY(!auto_ctrl.AuthorizeAndDispatch("nyx-secret-bearer-token-32bytes!", ssrf_nav, nullptr, "http://127.0.0.1:41234").allowed);

  nyxium::iso::AutomationCommand ok_eval{"Runtime.evaluate", "", "document.title",
                                         ExecutionWorld::kIsolatedUtility};
  const auto ok_res = auto_ctrl.AuthorizeAndDispatch("Bearer nyx-secret-bearer-token-32bytes!", ok_eval, nullptr, "http://127.0.0.1:41234");
  NYX_VERIFY(ok_res.allowed && ok_res.status_code == 200 && !ok_res.leaked_to_page_main &&
             ok_res.executed_world == ExecutionWorld::kIsolatedUtility);

  // Enforce >=32-char token, fail-closed Origin even when allowed_origins is empty, and forbid privileged eval.
  IsolatedAutomationController weak_ctrl("short-token", {}, {});
  NYX_VERIFY(weak_ctrl.AuthorizeAndDispatch("short-token", ok_eval, nullptr, "").status_code == 401);

  IsolatedAutomationController empty_origin_ctrl("nyx-secret-bearer-token-32bytes!", {}, {});
  NYX_VERIFY(empty_origin_ctrl.AuthorizeAndDispatch("nyx-secret-bearer-token-32bytes!", ok_eval, nullptr, "https://evil.example").status_code == 403);
  NYX_VERIFY(empty_origin_ctrl.AuthorizeAndDispatch("nyx-secret-bearer-token-32bytes!", ok_eval, nullptr, "").status_code == 200);

  const auto priv_eval = auto_ctrl.AuthorizeAndDispatch(
      "Bearer nyx-secret-bearer-token-32bytes!",
      {"Runtime.evaluate", "", "1+1", ExecutionWorld::kBrowserPrivileged}, nullptr,
      "http://127.0.0.1:41234");
  NYX_VERIFY(!priv_eval.allowed && priv_eval.status_code == 403 &&
             priv_eval.reason == "forbidden_privileged_eval");
  const auto priv_expr = auto_ctrl.AuthorizeAndDispatch(
      "Bearer nyx-secret-bearer-token-32bytes!",
      {"Custom.op", "", "alert(1)", ExecutionWorld::kBrowserPrivileged}, nullptr,
      "http://127.0.0.1:41234");
  NYX_VERIFY(!priv_expr.allowed && priv_expr.status_code == 403 &&
             priv_expr.reason == "forbidden_privileged_eval");
  const auto priv_safe = auto_ctrl.AuthorizeAndDispatch(
      "Bearer nyx-secret-bearer-token-32bytes!",
      {"Emulation.setUserAgentOverride", "", "", ExecutionWorld::kBrowserPrivileged}, nullptr,
      "http://127.0.0.1:41234");
  NYX_VERIFY(priv_safe.allowed && priv_safe.status_code == 200);

  // 4. WinDeviceIdentity & PolicySwitches: machine ID suppression, RFC5342 local MAC, CLI switch serialization.
  storage.SetSwitch(kSwitchDisableMachineId, "1");
  storage.SetSwitch(kSwitchDisableAiMode, "1");
  storage.SetSwitch(kSwitchHideInspector, "1");
  storage.SetSwitch(kSwitchPopupMode, "block");
  storage.SetSwitch(kSwitchClipboardMode, "isolate");
  const auto dev = ResolveDeviceIdentity(storage, ctx1);
  NYX_VERIFY(dev.machine_id_disabled);
  NYX_VERIFY(!dev.effective_machine_guid.empty());
  NYX_VERIFY(dev.effective_mac_address.size() == 17U &&
             (dev.effective_mac_address[1] == '2' || dev.effective_mac_address[1] == '6' ||
              dev.effective_mac_address[1] == 'a' || dev.effective_mac_address[1] == 'e'));
  const auto pol = ResolvePolicySnapshot(storage, ctx1);
  NYX_VERIFY(pol.disable_ai_mode && pol.hide_inspector && pol.popup_mode == "block" &&
             pol.clipboard_mode == "isolate");
  const auto flags = SerializeCommandLineSwitches(pol, storage, ctx1);
  bool has_disable_ai = false;
  for (const auto& f : flags) {
    if (f == "--nyx-disable-ai-mode") has_disable_ai = true;
  }
  NYX_VERIFY(has_disable_ai);
}

void TestPortableDoubleParsingAndIosCBridge() {
  nyxium::base::ScopedProfileStorage storage;
  const nyxium::base::ContextScope ctx{"profDouble", 1U, false};
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.pos", "1.5"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.neg", "-0.25"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.ws", "  42.125 \t"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.dot", ".5"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.exp", "1.25e2"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.zero", "0"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.subnormal", "5e-324"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.sub_neg", "-1e-315"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.min_norm", "2.2250738585072014e-308"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.max_norm", "1.7976931348623157e+308"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.trail", "1.5abc"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.empty", ""));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.nan", "NaN"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.inf", "inf"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.hex", "0x1.0p0"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.over", "1e999"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.under", "1e-400"));
  NYX_VERIFY(storage.Set(ctx, "*", 0U, "d.bad_exp", "1e"));

  const auto pos = storage.GetDouble(ctx, "d.pos");
  NYX_VERIFY(pos.has_value() && std::abs(*pos - 1.5) < 1e-12);
  const auto neg = storage.GetDouble(ctx, "d.neg");
  NYX_VERIFY(neg.has_value() && std::abs(*neg - (-0.25)) < 1e-12);
  const auto ws = storage.GetDouble(ctx, "d.ws");
  NYX_VERIFY(ws.has_value() && std::abs(*ws - 42.125) < 1e-12);
  const auto dot = storage.GetDouble(ctx, "d.dot");
  NYX_VERIFY(dot.has_value() && std::abs(*dot - 0.5) < 1e-12);
  const auto exp = storage.GetDouble(ctx, "d.exp");
  NYX_VERIFY(exp.has_value() && std::abs(*exp - 125.0) < 1e-12);
  const auto zero = storage.GetDouble(ctx, "d.zero");
  NYX_VERIFY(zero.has_value() && *zero == 0.0);
  const auto sub = storage.GetDouble(ctx, "d.subnormal");
  NYX_VERIFY(sub.has_value() && *sub > 0.0 && *sub < 1e-320);
  const auto sub_neg = storage.GetDouble(ctx, "d.sub_neg");
  NYX_VERIFY(sub_neg.has_value() && *sub_neg < 0.0 && *sub_neg > -1e-310);
  const auto min_norm = storage.GetDouble(ctx, "d.min_norm");
  NYX_VERIFY(min_norm.has_value() && *min_norm > 0.0);
  const auto max_norm = storage.GetDouble(ctx, "d.max_norm");
  NYX_VERIFY(max_norm.has_value() && std::isfinite(*max_norm));

  NYX_VERIFY(!storage.GetDouble(ctx, "d.trail").has_value());
  NYX_VERIFY(!storage.GetDouble(ctx, "d.empty").has_value());
  NYX_VERIFY(!storage.GetDouble(ctx, "d.nan").has_value());
  NYX_VERIFY(!storage.GetDouble(ctx, "d.inf").has_value());
  NYX_VERIFY(!storage.GetDouble(ctx, "d.hex").has_value());
  NYX_VERIFY(!storage.GetDouble(ctx, "d.over").has_value());
  NYX_VERIFY(!storage.GetDouble(ctx, "d.under").has_value());
  NYX_VERIFY(!storage.GetDouble(ctx, "d.bad_exp").has_value());

  // C ABI bridge checks (NyxiumCoreCBridge).
  NYX_VERIFY(nyxium_is_forbidden_ip("0x7f000001"));
  NYX_VERIFY(nyxium_is_forbidden_ip("64:ff9b::127.0.0.1"));
  NYX_VERIFY(nyxium_is_forbidden_ip("203.0.113.10"));
  NYX_VERIFY(!nyxium_is_forbidden_ip("1.1.1.1"));
  NYX_VERIFY(!nyxium_is_forbidden_ip("93.184.216.34"));
  NYX_VERIFY(!nyxium_is_forbidden_ip(nullptr));

  NYX_VERIFY(nyxium_is_localhost_domain("localhost."));
  NYX_VERIFY(nyxium_is_localhost_domain("sub.localhost"));
  NYX_VERIFY(!nyxium_is_localhost_domain("example.com"));
  NYX_VERIFY(!nyxium_is_localhost_domain(nullptr));

  char reason[128]{};
  char host[256]{};
  uint16_t port = 0;
  NYX_VERIFY(!nyxium_validate_destination_url(
      "http://169.254.169.254/latest", false, reason, sizeof(reason), host, sizeof(host), &port));
  NYX_VERIFY(std::string(reason) == "ssrf_forbidden_host");
  NYX_VERIFY(std::string(host) == "169.254.169.254");
  NYX_VERIFY(port == 80U);

  NYX_VERIFY(nyxium_validate_destination_url(
      "https://example.com:8443/path", false, reason, sizeof(reason), host, sizeof(host), &port));
  NYX_VERIFY(std::string(host) == "example.com");
  NYX_VERIFY(port == 8443U);

  NYX_VERIFY(nyxium_validate_destination_url(
      "http://127.0.0.1:8080/ok", true, reason, sizeof(reason), host, sizeof(host), &port));
  NYX_VERIFY(port == 8080U);

  NYX_VERIFY(!nyxium_validate_destination_url(
      nullptr, false, reason, sizeof(reason), host, sizeof(host), &port));
  NYX_VERIFY(std::string(reason) == "invalid_url");

  char tiny[4]{};
  NYX_VERIFY(!nyxium_validate_destination_url(
      "http://169.254.169.254/latest", false, tiny, sizeof(tiny), tiny, sizeof(tiny), nullptr));
  NYX_VERIFY(tiny[3] == '\0');

  NYX_VERIFY(nyxium_fnv1a32_nonzero("profile-alpha") != 0U);
  NYX_VERIFY(nyxium_fnv1a32_nonzero("") != 0U);
  NYX_VERIFY(nyxium_fnv1a32_nonzero(nullptr) != 0U);

  NYX_VERIFY(nyxium_constant_time_equals("secret-123", "secret-123"));
  NYX_VERIFY(!nyxium_constant_time_equals("secret-123", "secret-124"));
  NYX_VERIFY(!nyxium_constant_time_equals("abc", "abcd"));
  NYX_VERIFY(!nyxium_constant_time_equals(nullptr, nullptr));

  char enc_buf[256]{};
  char dec_buf[256]{};
  const size_t enc_len = nyxium_encode_config_line("a:1", enc_buf, sizeof(enc_buf));
  NYX_VERIFY(enc_len == 6U && std::string(enc_buf) == "613a31");
  const size_t dec_len = nyxium_decode_config_line(enc_buf, dec_buf, sizeof(dec_buf));
  NYX_VERIFY(dec_len == 3U && std::string(dec_buf) == "a:1");

  const char* long_plain = "nyxium.url.custom:https://example.com:8443/path";
  const size_t full_enc_len = nyxium_encode_config_line(long_plain, enc_buf, sizeof(enc_buf));
  NYX_VERIFY(full_enc_len > 0U && full_enc_len < sizeof(enc_buf));
  const size_t full_dec_len = nyxium_decode_config_line(enc_buf, dec_buf, sizeof(dec_buf));
  NYX_VERIFY(full_dec_len == std::string(long_plain).size() && std::string(dec_buf) == long_plain);

  NYX_VERIFY(nyxium_decode_config_line("not-hex!", dec_buf, sizeof(dec_buf)) == 0U);
  NYX_VERIFY(dec_buf[0] == '\0');
  NYX_VERIFY(nyxium_decode_config_line("abc", dec_buf, sizeof(dec_buf)) == 0U);

  char trunc_buf[4]{};
  const size_t needed = nyxium_encode_config_line("a:1", trunc_buf, sizeof(trunc_buf));
  NYX_VERIFY(needed == 6U && trunc_buf[3] == '\0');
}

}  // namespace

int main() {
  TestCryptoCodecAndSwitches();
  TestScopedProfileStorageIsolationAndWorkerMirror();
  TestSsrfTlsHttpWebRtcAndRotatingProxy();
  TestStockCostParityAndZeroNoiseFingerprint();
  TestIsolationAndPlatformPolicyLayers();
  TestPortableDoubleParsingAndIosCBridge();
  std::cout << "[nyxium_cpp_tests] All C++ Core checks (Tasks 1-4) passed.\n";
  return 0;
}
