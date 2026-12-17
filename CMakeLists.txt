cmake_minimum_required(VERSION 3.20)
project(nyxium_antidetect_browser LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_library(nyxium_core STATIC
  engine/nyxium_core/base/crypto_codec.cc
  engine/nyxium_core/base/nyxium_switches.cc
  engine/nyxium_core/base/scoped_storage.cc
  engine/nyxium_core/net/ssrf_guard.cc
  engine/nyxium_core/net/tls_ja4_h2.cc
  engine/nyxium_core/net/http_job_hooks.cc
  engine/nyxium_core/net/webrtc_socks5_bridge.cc
  engine/nyxium_core/net/rotating_proxy_service.cc
  engine/nyxium_core/fingerprint/stock_cost_parity.cc
  engine/nyxium_core/fingerprint/canvas_gpu_variation.cc
  engine/nyxium_core/fingerprint/audio_clientrects_preset.cc
  engine/nyxium_core/fingerprint/fonts_navigator_coherent.cc
  engine/nyxium_core/isolation/one_shot_setter_registry.cc
  engine/nyxium_core/isolation/v8_reflection_cloak.cc
  engine/nyxium_core/isolation/isolated_automation_controller.cc
  engine/nyxium_core/platform/win_device_identity.cc
  engine/nyxium_core/platform/policy_switches.cc
  ios/NyxiumCoreCBridge/NyxiumCoreCBridge.cpp
)

target_include_directories(nyxium_core PUBLIC
  ${CMAKE_CURRENT_SOURCE_DIR}/engine
  ${CMAKE_CURRENT_SOURCE_DIR}/ios/NyxiumCoreCBridge
)

enable_testing()
add_executable(nyxium_cpp_tests tests/cpp/nyxium_cpp_tests.cc)
target_link_libraries(nyxium_cpp_tests PRIVATE nyxium_core)
if(WIN32)
  target_link_libraries(nyxium_core PRIVATE ws2_32)
  target_link_libraries(nyxium_cpp_tests PRIVATE ws2_32)
endif()

if(MSVC)
  target_compile_options(nyxium_core PRIVATE /W4 /WX /utf-8)
  target_compile_options(nyxium_cpp_tests PRIVATE /W4 /WX /utf-8)
else()
  target_compile_options(nyxium_core PRIVATE -Wall -Wextra -Wpedantic -Werror)
  target_compile_options(nyxium_cpp_tests PRIVATE -Wall -Wextra -Wpedantic -Werror)
endif()

add_test(NAME nyxium_cpp_tests COMMAND nyxium_cpp_tests)
