/** 5-language UI dictionary (vi, en, ru, zh-CN, zh-TW) for Nyxium Control Center. */
export const DASHBOARD_I18N_SCRIPT = `
      const NYX_I18N = {
        vi: {
          "nav.all": "Tất cả hồ sơ",
          "nav.running": "Đang chạy",
          "nav.isp": "Vượt chặn ISP",
          "nav.shield": "Nyxium Shield",
          "nav.trash": "Thùng rác",
          "nav.agent": "AI Agent & MCP",
          "nav.proxies": "Kho & Proxy",
          "nav.scripts": "Scripts & Lịch",
          "nav.extensions": "Tiện ích mở rộng",
          "nav.services": "Dịch vụ & Runtime",
          "nav.settings": "Cài đặt",
          "nav.engine": "Trình duyệt",
          "nav.mobile": "Mobile & QR LAN",
          "nav.updates": "Cập nhật",
          "btn.newProfile": "Tạo hồ sơ",
          "btn.importExport": "Nhập / Xuất",
          "btn.columns": "Cột hiển thị",
          "settings.general": "Chung",
          "settings.account": "Tài khoản & Cloud",
          "settings.workspace": "Workspace & Nhóm",
          "settings.developer": "Developer & API",
          "settings.language": "Ngôn ngữ giao diện",
        },
        en: {
          "nav.all": "All Profiles",
          "nav.running": "Running",
          "nav.isp": "ISP Bypass",
          "nav.shield": "Nyxium Shield",
          "nav.trash": "Trash",
          "nav.agent": "AI Agent & MCP",
          "nav.proxies": "Proxies",
          "nav.scripts": "Scripts & Scheduler",
          "nav.extensions": "Extensions",
          "nav.services": "Services & Runtimes",
          "nav.settings": "Settings",
          "nav.engine": "Browser Engine",
          "nav.mobile": "Mobile & QR LAN",
          "nav.updates": "Updates",
          "btn.newProfile": "New Profile",
          "btn.importExport": "Import / Export",
          "btn.columns": "Columns",
          "settings.general": "General",
          "settings.account": "Account & Cloud",
          "settings.workspace": "Workspace & Team",
          "settings.developer": "Developer & API",
          "settings.language": "Interface Language",
        },
        ru: {
          "nav.all": "Все профили",
          "nav.running": "Запущенные",
          "nav.isp": "Обход ISP",
          "nav.shield": "Nyxium Shield",
          "nav.trash": "Корзина",
          "nav.agent": "ИИ Агент и MCP",
          "nav.proxies": "Прокси",
          "nav.scripts": "Скрипты и Расписание",
          "nav.extensions": "Расширения",
          "nav.services": "Сервисы и Ядра",
          "nav.settings": "Настройки",
          "nav.engine": "Браузерное ядро",
          "nav.mobile": "Мобильный и QR LAN",
          "nav.updates": "Обновления",
          "btn.newProfile": "Новый профиль",
          "btn.importExport": "Импорт / Экспорт",
          "btn.columns": "Столбцы",
          "settings.general": "Общие",
          "settings.account": "Аккаунт и Облако",
          "settings.workspace": "Рабочая область",
          "settings.developer": "Разработчик и API",
          "settings.language": "Язык интерфейса",
        },
        "zh-CN": {
          "nav.all": "所有配置",
          "nav.running": "运行中",
          "nav.isp": "ISP 绕过",
          "nav.shield": "Nyxium 防护",
          "nav.trash": "回收站",
          "nav.agent": "AI 智能体 & MCP",
          "nav.proxies": "代理管理",
          "nav.scripts": "脚本与定时",
          "nav.extensions": "浏览器扩展",
          "nav.services": "服务与内核",
          "nav.settings": "设置",
          "nav.engine": "浏览器引擎",
          "nav.mobile": "移动端 & QR LAN",
          "nav.updates": "更新中心",
          "btn.newProfile": "新建配置",
          "btn.importExport": "导入 / 导出",
          "btn.columns": "显示列",
          "settings.general": "常规",
          "settings.account": "账号与云端",
          "settings.workspace": "工作区与团队",
          "settings.developer": "开发者与 API",
          "settings.language": "界面语言",
        },
        "zh-TW": {
          "nav.all": "所有設定檔",
          "nav.running": "執行中",
          "nav.isp": "ISP 繞過",
          "nav.shield": "Nyxium 防護",
          "nav.trash": "資源回收筒",
          "nav.agent": "AI 代理 & MCP",
          "nav.proxies": "代理管理",
          "nav.scripts": "腳本與排程",
          "nav.extensions": "瀏覽器擴充功能",
          "nav.services": "服務與核心",
          "nav.settings": "設定",
          "nav.engine": "瀏覽器引擎",
          "nav.mobile": "行動端 & QR LAN",
          "nav.updates": "更新中心",
          "btn.newProfile": "新增設定檔",
          "btn.importExport": "匯入 / 匯出",
          "btn.columns": "顯示欄位",
          "settings.general": "一般",
          "settings.account": "帳號與雲端",
          "settings.workspace": "工作區與團隊",
          "settings.developer": "開發者與 API",
          "settings.language": "介面語言",
        }
      };

      const LANG_KEY = "nyxium.ui.lang";
      let currentUiLang = "vi";
      try {
        const savedLang = localStorage.getItem(LANG_KEY);
        if (savedLang && NYX_I18N[savedLang]) currentUiLang = savedLang;
      } catch (_) {}

      function t(key, fallback) {
        const dict = NYX_I18N[currentUiLang] || NYX_I18N.vi;
        return dict[key] || NYX_I18N.vi[key] || fallback || key;
      }

      function applyUiLanguage(lang) {
        if (!NYX_I18N[lang]) return;
        currentUiLang = lang;
        try { localStorage.setItem(LANG_KEY, lang); } catch (_) {}
        document.documentElement.lang = lang;
        document.querySelectorAll("[data-i18n]").forEach((node) => {
          const key = node.getAttribute("data-i18n");
          if (key) node.textContent = t(key, node.textContent);
        });
        const sel = document.getElementById("set-lang");
        if (sel && sel.value !== lang) sel.value = lang;
      }
`;
