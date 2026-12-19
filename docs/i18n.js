// All page text in English and Chinese. {name} marks a value filled in by app.js.
// Keys ending in .body/.safety (used with data-i18n-html) are HTML written here, never user data.
window.I18N = {
  en: {
    'demo.enter':'Explore the demo · No sign-in',
    locked: 'Dropbox locked',
    invalidDue: 'Deadline unclear',
    'ti.check': 'Check previous submissions', 'ti.found': 'Schoology has a submitted revision. Check Schoology for its contents.', 'ti.none': 'No submitted revision found.',
    'sync.partial': 'Partial sync. Refresh or check Schoology.',
    'sync.scope.course': 'Past course details',
    'sync.scope.grades': 'Gradebook',
    'sync.scope.overall': 'Course totals',
    'sync.scope.pastOverall': 'Past course totals',
    'sync.scope.gradeConflict': 'Assignment grades',
    'sync.scope.deadline': 'Deadlines',
    'sync.scope.assignments': 'Assignment lists',
    'sync.scope.submission': 'Submission checks',
    'sync.reason.timeout': 'timed out',
    'sync.reason.forbidden': 'access denied',
    'sync.reason.notFound': 'not found',
    'sync.reason.rateLimit': 'rate limited',
    'sync.reason.badResponse': 'invalid response',
    'sync.reason.unavailable': 'service unavailable',
    'sync.reason.requestFailed': 'request failed',
    'sync.reason.conflict': 'conflicting values', 'sync.reason.ambiguous': 'several past courses could match',
    'sync.reason.invalidDate': 'invalid or ambiguous date',
    partial: 'Some data is missing. Counts may be incomplete. Refresh or check Schoology.',
    'ti.blocked': 'Could not check previous submissions. Nothing was sent.',
    'ti.choose': 'Choose either files or a typed answer.',
    'ti.unknown': 'Submission unconfirmed. Check Schoology before retrying.',
    'logout.warn': 'Signed out locally. Remote sign-out could not be confirmed.',
    'nav.label': 'Main navigation', 'nav.overview': 'Overview', 'nav.assignments': 'Assignments', 'nav.courses': 'Courses', 'nav.account': 'Account',
    'lang.switch': '切换到中文', 'theme.label': 'Appearance', 'theme.light': 'Light', 'theme.system': 'Match system', 'theme.dark': 'Dark',
    'theme.toast.light': 'Light mode', 'theme.toast.dark': 'Dark mode', 'theme.toast.system': 'Following your system',
    refresh: 'Refresh from Schoology', 'help.title': 'Guide and safety notes', close: 'Close', cancel: 'Cancel',

    'ov.hello': 'Hi, {name} 👋', 'ov.loading': 'Loading from Schoology…', 'ov.updated': 'Updated {time}', 'ov.dueSoon': '{n} due in 48 hours',
    'ov.seeAll': 'All assignments', 'ov.week': 'Due in the next 7 days', 'ov.weekHint': 'Tap a bar', 'ov.grades': 'Grades by course',
    'ov.avg': 'Average {v}', 'ov.upcoming': 'Upcoming', 'ov.manage': 'See all →', 'ov.recent': 'Past 14 days', 'ov.items': '{n} items',
    'ov.nothingDue': 'Nothing due. 🎉', 'ov.nothingRecent': 'Nothing in the last two weeks.', 'ov.noGrades': 'No grades yet.',
    'day.today': 'Today', 'day.tomorrow': 'Tmrw', 'ov.dayTip': '{day}: {n} due',

    'k.avg': 'Average grade', 'k.avgFoot': 'unweighted · {n} courses', 'k.todo': 'To do', 'k.todoFoot': '{n} due within 48 hours',
    'k.recent': 'Past 14 days', 'k.recentFoot': '{n} missing', 'k.recentFootOk': 'none missing', 'k.next': 'Next due', 'k.allDone': 'All caught up 🎉', 'k.keepUp': 'Nice work',

    'r.hour': 'Due within 1 hour', 'r.hours': 'Due in {n} h', 'r.tomorrow': 'Due tomorrow', 'r.days': 'Due in {n} days', 'r.ago': '{n} d ago', 'r.noDue': 'No due date', 'r.pastDue': 'Past due',
    'status.Missing': 'Missing', 'status.Excused': 'Excused', 'status.Incomplete': 'Incomplete', 'status.Pending': 'Pending', 'status.done': 'Done', 'status.turnedIn': 'Turned in',

    'as.title': 'Assignments', 'as.sub': 'Tap a card for details, grades and Turn in. The circle saves personal progress without submitting work.',
    'as.grid': 'Grid', 'as.list': 'List', 'as.search': 'Search assignments or courses…', 'as.allCourses': 'All courses', 'as.none': 'No assignments match. ✨',
    'as.more': 'Show more',
    'f.all': 'All', 'f.upcoming': 'Upcoming', 'f.soon': 'Next 48 h', 'f.recent': 'Past 14 days', 'f.missing': 'Missing', 'f.done': 'Done',
    'tog.done': 'Marked personally complete', 'tog.undone': 'Marked not done',

    'co.title': 'Courses', 'co.sub': 'Tap a course to see every grade, by grading period and category.', 'co.count': '{n} courses',
    'co.todo': '{n} to do', 'co.graded': '{n} graded', 'co.past': 'Past course', 'co.trend': 'Grade by grading period',
    'co.upcoming': 'Coming up in this course', 'co.grades': 'All grades', 'co.noGradebook': 'No grades yet for this course.', 'co.loadErr': 'Could not load assignments for this course.', 'co.noItems': 'No graded items.',

    'm.type.assignment': 'Assignment', 'm.type.assessment': 'Test/Quiz', 'm.type.assessment_v2': 'Test/Quiz', 'm.type.discussion': 'Discussion',
    'm.score': 'Score: {g} / {max}', 'm.scoreNoMax': 'Score: {g}', 'm.max': 'Out of {max} points (not graded yet)', 'm.notGraded': 'Not graded yet',
    'm.due': 'Due {when}', 'm.markDone': '✓ Mark done', 'm.markUndone': 'Mark not done', 'm.open': 'Open in Schoology ↗', 'm.doneLabel': 'Done', 'm.todoLabel': 'To do',

    'ti.title': 'Turn in', 'ti.files': 'Files (up to 25 MB each)', 'ti.text': 'Or type your answer', 'ti.send': 'Turn in to Schoology',
    'ti.note': 'This is a real submission: your teacher will see it. Choose either files or a typed answer.',
    'ti.pick': 'Pick a file or type your answer first.', 'ti.big': '{name} is bigger than 25 MB.', 'ti.confirm': 'Turn this in to Schoology for "{title}"?\nYour teacher will see it.',
    'ti.uploading': 'Uploading {i}/{n}: {name}…', 'ti.sending': 'Turning in…', 'ti.ok': 'Turned in! ✓', 'ti.late': 'Turned in (marked late by Schoology).', 'ti.again': 'Turned in ✓ (you can send another)',

    'tc.title': 'Theme color', 'tc.sub': 'Pick the main color for buttons, charts and highlights. Saved on this device.', 'tc.custom': 'Custom', 'tc.default': 'Default', 'tc.saved': 'Theme color saved',
    'doc.title': 'Documents', 'doc.none': 'No documents linked yet.', 'doc.create': 'Create Word document', 'doc.pick': 'Pick from OneDrive',
    'doc.paste': 'Paste a link', 'doc.pastePh': 'https://… (Word, Notability, Google Docs…)', 'doc.namePh': 'Name (optional)', 'doc.save': 'Save link',
    'doc.open': 'Open ↗', 'doc.remove': 'Remove link', 'doc.removeConfirm': 'Remove "{name}" from this assignment? The file itself is not deleted.',
    'doc.created': 'Created in OneDrive: {name}', 'doc.linked': 'Linked: {name}', 'doc.creating': 'Creating…',
    'doc.via.created': 'made here', 'doc.via.picked': 'from OneDrive', 'doc.via.pasted': 'pasted link',
    'doc.connectHint': 'Connect Microsoft to create Word documents and pick OneDrive files here.', 'doc.connect': 'Connect Microsoft',
    'ms.title': 'Microsoft (Word & OneDrive)', 'ms.mock': 'Test mode: sample files',
    'ms.sub': 'Connect your school Microsoft account to create Word documents for assignments and link OneDrive files. Each device connects on its own.',
    'ms.connected': 'Connected: {name}', 'ms.notConnected': 'Not connected.', 'ms.connect': 'Connect Microsoft', 'ms.disconnect': 'Disconnect Microsoft', 'ms.done': 'Microsoft connected',
    'pk.title': 'Pick a file from OneDrive', 'pk.search': 'Search OneDrive…', 'pk.root': 'OneDrive', 'pk.empty': 'Nothing here.', 'pk.loading': 'Loading…', 'pk.for': 'For: {title}',
    'co.back': '← All courses', 'co.tabAssign': 'Assignments', 'co.tabFiles': 'Files & materials', 'co.tabGrades': 'Grades', 'co.points': '{e} / {p} raw pts', 'co.noPoints': 'No points yet',
    'co.assignNone': 'No assignments in this course.',
    'co.gradeUnknown': 'This grade is unknown: more than one past course could be this one. Look for them in your course list, or check Schoology.', 'co.pointsNote': 'Raw points only. Your official grade is the one Schoology gives.', 'co.pointsDiffer': 'Raw points add up to {raw}, but your official grade is {grade}. Teachers can weight or adjust grades, so go by the official one.',
    'mat.partial': 'Some materials could not be loaded, so this list may be incomplete. Try again later or check Schoology.', 'file.partial': 'Some files could not be loaded. Check this assignment on Schoology.', 'res.partial': 'Some resources could not be loaded, so this list may be incomplete.', 'mat.kind.other': 'Other',
    'mat.loading': 'Loading…', 'mat.empty': 'This folder is empty.', 'mat.open': 'Open ↗', 'mat.top': 'Course',
    'file.opening': 'Opening file…', 'file.blocked': 'Schoology only allows this file on its own site', 'file.attached': 'Attachments', 'file.mine': 'What you turned in',
    'mat.kind.folder': 'Folder', 'mat.kind.file': 'File', 'mat.kind.link': 'Link', 'mat.kind.page': 'Page', 'mat.kind.assignment': 'Assignment', 'mat.kind.discussion': 'Discussion', 'mat.kind.assessment': 'Test/Quiz',
    'res.title': 'My Schoology resources', 'res.sub': 'Your Schoology Resources, plus collections shared by your groups.', 'res.mine': 'Yours', 'res.group': 'Group',
    'res.empty': 'Empty', 'res.none': 'No resources found.', 'res.loading': 'Loading…', 'res.na': 'Can\'t open this collection',
    'ac.title': 'Account', 'ac.sub': 'This device is signed out after 60 days without a visit, or when you sign out.',
    'ac.signOut': 'Sign out', 'ac.openSgy': 'Open Schoology ↗', 'ac.disconnect': 'Delete site data',
    'ac.note': 'Delete your data here for the current sign-in. To revoke Schoology access, use Schoology separately.',
    'ac.sgyUser': 'Signed in with Schoology',

    'au.title': 'Sign in', 'au.sub': 'See all your Schoology work and grades in one place.',
    'au.sgyTitle': 'Sign in with Schoology', 'au.sgyText': 'Use your normal Troy school login (Microsoft) on Schoology\'s own page. Nothing to copy, no extra password.', 'au.sgyBtn': 'Sign in with Schoology',
    'au.loginTitle': 'Have an account? Sign in', 'au.username': 'Username', 'au.password': 'Password', 'au.showPw': 'Show or hide password',
    'au.loginBtn': 'Sign in →', 'au.lockNote': '5 wrong passwords in a row lock the account for 5 minutes.',
    'au.signingIn': 'Signing in…', 'au.ended': 'Your sign-in ended. Please sign in again.', 'au.disconnected': 'Disconnected. Your key was deleted from this site.',
    'au.regTitle': 'First time? Connect Schoology',
    'st.1': 'Get key', 'st.1s': 'Open API page', 'st.2': 'Paste key', 'st.3': 'Account', 'st.3s': 'New password',
    'st.1text': 'Open your Schoology API page (sign in with your school Microsoft account if asked):', 'st.1btn': 'Open troyschools.schoology.com/api ↗',
    'st.1copy': 'Copy these two values from that page:', 'st.next1': 'Copied, next →',
    'st.keyPh': 'Paste your Consumer Key', 'st.secretPh': 'Paste your Consumer Secret', 'st.back': '← Back', 'st.next2': 'Next: password →',
    'st.user': 'Choose a username', 'st.userPh': 'e.g. alex.chen', 'st.pw': 'Password (8+ characters, not your school password)', 'st.pw2': 'Password again',
    'st.connect': 'Connect →', 'st.resetNote': 'Forgot your password? Connect again with the same key and username to set a new one.',
    'st.checking': 'Checking with Schoology…', 'st.short': 'Use at least 8 characters for the password.', 'st.mismatch': 'The two passwords don\'t match.', 'st.needKey': 'Paste your Consumer Key and Secret first (step 2).',
    'pw.0': 'Empty', 'pw.1': 'Weak', 'pw.2': 'OK', 'pw.3': 'Good', 'pw.4': 'Strong',

    'd.title': 'Delete site data', 'd.sub': 'This permanently removes your workspace, document links and any saved account and API key for this sign-in. All its devices will be signed out. Schoology records and OneDrive files are unaffected.',
    'd.pw': 'Enter your site password to confirm', 'd.oauth': 'Type DELETE to confirm', 'd.confirm': 'Delete permanently',

    'err.server': 'Can\'t reach the server. Is it running?', 'err.retry': '{msg} Tap refresh to try again.',

    'g.title': 'Guide and safety notes', 'g.sub': 'How to connect, turn in work, and stay safe',
    'g.body': `
      <h3>Easiest: Sign in with Schoology</h3>
      <p>If you see the <b>Sign in with Schoology</b> button, tap it, sign in with your school Microsoft account on the real Schoology/Microsoft page, and tap <b>Approve</b>. You come straight back here. Your school password never goes through this site.</p>
      <h3>Other way: connect with an API key</h3>
      <ol>
        <li>Tap <b>Open troyschools.schoology.com/api</b> and sign in with your school Microsoft account if asked.</li>
        <li>Copy the <b>Consumer Key</b> and <b>Consumer Secret</b> (tap the button to request or show them first, if there is one).</li>
        <li>Paste them in step 2, then pick a username and a new password in step 3. Next time just sign in with those.</li>
      </ol>
      <h3>Documents for an assignment</h3>
      <p>Open an assignment and use <b>Documents</b>. <b>Paste a link</b> to any document (Word, Notability, Google Docs…) to keep it with that assignment. Once Microsoft is connected (Account page), <b>Create Word document</b> makes one in your OneDrive and opens it in Word, and <b>Pick from OneDrive</b> links a file you already have. Removing a link never deletes the file.</p>
      <h3>Turning in homework</h3>
      <p>Open an assignment that takes submissions and use <b>Turn in</b>: pick files or type your answer. It goes straight to your teacher's Schoology dropbox, the same as turning it in on Schoology. Check there if you're unsure.</p>`,
    'g.safety': `
      <div class="safety-tile"><strong style="color:var(--amber);">🔑 Your key is like a password</strong>Anyone with your Consumer Key and Secret can read your classes and grades and act as you in Schoology. Never screenshot or send them to anyone.</div>
      <div class="safety-tile"><strong style="color:var(--sage);">🛡️ Locked with your password</strong>Your key is saved in its own encrypted file, locked with your username + password. The site keeps only a scrambled hash of your password. 5 wrong tries lock the account for 5 minutes.</div>
      <div class="safety-tile"><strong style="color:var(--coral);">⚠️ Not an official site</strong>This is a student-made project, not a Troy School District or Schoology site. Only type your school password on schoology.com or microsoftonline.com pages, never here.</div>
      <div class="safety-tile"><strong style="color:var(--accent);">🚪 Shared devices</strong>Sign out when you're done on a shared computer. Use Delete site data any time to delete your account, personal workspace and key from this site.</div>`,
  },

  zh: {
    'demo.enter':'体验演示 · 无需登录',
    locked: '已禁止提交',
    invalidDue: '截止时间待核实',
    'ti.check': '查看历史提交', 'ti.found': 'Schoology 已有提交记录，请前往核对具体内容。', 'ti.none': '未查到已提交的版本。',
    'sync.partial': '部分数据未同步。请刷新或查看 Schoology。',
    'sync.scope.course': '历史课程信息',
    'sync.scope.grades': '成绩册',
    'sync.scope.overall': '课程总评',
    'sync.scope.pastOverall': '历史课程总评',
    'sync.scope.gradeConflict': '作业成绩',
    'sync.scope.deadline': '截止时间',
    'sync.scope.assignments': '作业列表',
    'sync.scope.submission': '提交记录核对',
    'sync.reason.timeout': '请求超时',
    'sync.reason.forbidden': '无访问权限',
    'sync.reason.notFound': '未找到',
    'sync.reason.rateLimit': '请求过于频繁',
    'sync.reason.badResponse': '响应无效',
    'sync.reason.unavailable': '服务不可用',
    'sync.reason.requestFailed': '请求失败',
    'sync.reason.conflict': '数据冲突', 'sync.reason.ambiguous': '有多个历史课程可能对应',
    'sync.reason.invalidDate': '日期无效或有歧义',
    partial: '部分数据未能同步，统计可能不完整。请刷新或查看 Schoology。',
    'ti.blocked': '无法核对历史提交，本次未提交作业。',
    'ti.choose': '请选择上传文件或输入答案，不能同时提交。',
    'ti.unknown': '尚未确认提交，请先在 Schoology 核实，再决定是否重试。',
    'logout.warn': '已在本机退出，无法确认服务器是否已注销此次登录。',
    'nav.label': '主导航', 'nav.overview': '总览', 'nav.assignments': '作业清单', 'nav.courses': '课程中心', 'nav.account': '账户',
    'lang.switch': 'Switch to English', 'theme.label': '外观模式', 'theme.light': '浅色', 'theme.system': '跟随系统', 'theme.dark': '深色',
    'theme.toast.light': '已切换至浅色模式', 'theme.toast.dark': '已切换至深色模式', 'theme.toast.system': '已设为跟随系统外观',
    refresh: '从 Schoology 刷新', 'help.title': '连接指南与安全说明', close: '关闭', cancel: '取消',

    'ov.hello': '你好，{name} 👋', 'ov.loading': '正在从 Schoology 加载…', 'ov.updated': '更新于 {time}', 'ov.dueSoon': '{n} 项 48 小时内截止',
    'ov.seeAll': '查看全部作业', 'ov.week': '未来 7 天作业分布', 'ov.weekHint': '点击柱子查看', 'ov.grades': '各科成绩对比',
    'ov.avg': '均分 {v}', 'ov.upcoming': '即将截止', 'ov.manage': '查看全部 →', 'ov.recent': '过去 14 天', 'ov.items': '{n} 项',
    'ov.nothingDue': '暂无待交作业 🎉', 'ov.nothingRecent': '过去两周没有作业。', 'ov.noGrades': '暂无成绩。',
    'day.today': '今天', 'day.tomorrow': '明天', 'ov.dayTip': '{day}：{n} 项截止',

    'k.avg': '平均成绩', 'k.avgFoot': '未加权 · {n} 门课程', 'k.todo': '待完成', 'k.todoFoot': '其中 {n} 项 48 小时内截止',
    'k.recent': '过去 14 天', 'k.recentFoot': '{n} 项缺交', 'k.recentFootOk': '没有缺交', 'k.next': '最近截止', 'k.allDone': '全部完成 🎉', 'k.keepUp': '保持好节奏',

    'r.hour': '1 小时内截止', 'r.hours': '{n} 小时后截止', 'r.tomorrow': '明天截止', 'r.days': '{n} 天后截止', 'r.ago': '{n} 天前', 'r.noDue': '无截止日期', 'r.pastDue': '已过期',
    'status.Missing': '缺交', 'status.Excused': '免交', 'status.Incomplete': '未完成', 'status.Pending': '待评分', 'status.done': '已完成', 'status.turnedIn': '已提交',

    'as.title': '作业清单', 'as.sub': '点击卡片查看详情、成绩并提交作业。圆圈保存个人进度，不会提交作业。',
    'as.grid': '网格视图', 'as.list': '列表视图', 'as.search': '搜索作业或课程…', 'as.allCourses': '全部课程', 'as.none': '没有符合条件的作业 ✨',
    'as.more': '加载更多',
    'f.all': '全部', 'f.upcoming': '即将截止', 'f.soon': '48 小时内', 'f.recent': '近 14 天', 'f.missing': '缺交', 'f.done': '已完成',
    'tog.done': '已标记个人完成', 'tog.undone': '已恢复为待完成',

    'co.title': '课程中心', 'co.sub': '点击课程查看每一项成绩（按学期和类别）。', 'co.count': '{n} 门课程',
    'co.todo': '{n} 项待办', 'co.graded': '{n} 项已评分', 'co.past': '往期课程', 'co.trend': '各学期成绩',
    'co.upcoming': '本课程即将截止', 'co.grades': '全部成绩', 'co.noGradebook': '这门课还没有成绩。', 'co.loadErr': '无法加载这门课的作业。', 'co.noItems': '没有已评分项目。',

    'm.type.assignment': '作业', 'm.type.assessment': '测验', 'm.type.assessment_v2': '测验', 'm.type.discussion': '讨论',
    'm.score': '得分：{g} / {max}', 'm.scoreNoMax': '得分：{g}', 'm.max': '满分 {max} 分（尚未评分）', 'm.notGraded': '尚未评分',
    'm.due': '截止：{when}', 'm.markDone': '✓ 标记为已完成', 'm.markUndone': '标记为未完成', 'm.open': '在 Schoology 打开 ↗', 'm.doneLabel': '完成', 'm.todoLabel': '待交',

    'ti.title': '提交作业', 'ti.files': '文件（每个最大 25 MB）', 'ti.text': '或直接输入答案', 'ti.send': '提交到 Schoology',
    'ti.note': '这是真实提交，老师会看到。请选择上传文件或输入答案，不能同时提交。',
    'ti.pick': '请先选择文件或输入答案。', 'ti.big': '{name} 超过 25 MB。', 'ti.confirm': '确定把「{title}」提交到 Schoology 吗？\n老师会看到。',
    'ti.uploading': '正在上传 {i}/{n}：{name}…', 'ti.sending': '正在提交…', 'ti.ok': '已提交！✓', 'ti.late': '已提交（Schoology 标记为迟交）。', 'ti.again': '已提交 ✓（可以再交一份）',

    'tc.title': '主题颜色', 'tc.sub': '选择按钮、图表和高亮的主色，保存在本设备上。', 'tc.custom': '自定义', 'tc.default': '默认', 'tc.saved': '主题颜色已保存',
    'doc.title': '文档', 'doc.none': '还没有关联的文档。', 'doc.create': '新建 Word 文档', 'doc.pick': '从 OneDrive 选择',
    'doc.paste': '粘贴链接', 'doc.pastePh': 'https://…（Word、Notability、Google 文档…）', 'doc.namePh': '名称（可选）', 'doc.save': '保存链接',
    'doc.open': '打开 ↗', 'doc.remove': '移除链接', 'doc.removeConfirm': '从此作业移除“{name}”？文件本身不会被删除。',
    'doc.created': '已在 OneDrive 创建：{name}', 'doc.linked': '已关联：{name}', 'doc.creating': '正在创建…',
    'doc.via.created': '在本站创建', 'doc.via.picked': '来自 OneDrive', 'doc.via.pasted': '粘贴的链接',
    'doc.connectHint': '连接 Microsoft 后即可在这里新建 Word 文档、选择 OneDrive 文件。', 'doc.connect': '连接 Microsoft',
    'ms.title': 'Microsoft（Word 与 OneDrive）', 'ms.mock': '测试模式：示例文件',
    'ms.sub': '连接学校 Microsoft 账号后，可以为作业新建 Word 文档并关联 OneDrive 文件。每台设备需要单独连接。',
    'ms.connected': '已连接：{name}', 'ms.notConnected': '未连接。', 'ms.connect': '连接 Microsoft', 'ms.disconnect': '断开 Microsoft', 'ms.done': '已连接 Microsoft',
    'pk.title': '从 OneDrive 选择文件', 'pk.search': '搜索 OneDrive…', 'pk.root': 'OneDrive', 'pk.empty': '这里没有内容。', 'pk.loading': '加载中…', 'pk.for': '用于：{title}',
    'co.back': '← 全部课程', 'co.tabAssign': '作业', 'co.tabFiles': '文件与资料', 'co.tabGrades': '成绩', 'co.points': '原始分 {e} / {p}', 'co.noPoints': '暂无得分',
    'co.assignNone': '这门课没有作业。',
    'co.gradeUnknown': '成绩未知：有多个历史课程可能对应这门课。请在课程列表中查看它们，或到 Schoology 确认。', 'co.pointsNote': '这里只是原始分相加，正式成绩以 Schoology 给出的为准。', 'co.pointsDiffer': '原始分相加是 {raw}，但正式成绩是 {grade}。老师可能按类别加权或调整成绩，请以正式成绩为准。',
    'mat.partial': '部分资料没有加载成功，列表可能不完整。请稍后再试，或到 Schoology 查看。', 'file.partial': '部分文件没有加载成功，请到 Schoology 查看这个作业。', 'res.partial': '部分资源没有加载成功，列表可能不完整。', 'mat.kind.other': '其他',
    'mat.loading': '加载中…', 'mat.empty': '这个文件夹是空的。', 'mat.open': '打开 ↗', 'mat.top': '课程',
    'file.opening': '正在打开文件…', 'file.blocked': 'Schoology 只允许在它自己的网站上打开这个文件', 'file.attached': '附件', 'file.mine': '你提交的文件',
    'mat.kind.folder': '文件夹', 'mat.kind.file': '文件', 'mat.kind.link': '链接', 'mat.kind.page': '页面', 'mat.kind.assignment': '作业', 'mat.kind.discussion': '讨论', 'mat.kind.assessment': '测验',
    'res.title': '我的 Schoology 资源', 'res.sub': '你的 Schoology 资源，以及你所在小组分享的资源。', 'res.mine': '我的', 'res.group': '小组',
    'res.empty': '空', 'res.none': '没有找到资源。', 'res.loading': '加载中…', 'res.na': '无法打开这个资源集',
    'ac.title': '账户', 'ac.sub': '60 天没有访问，或你主动退出时，本设备会退出登录。',
    'ac.signOut': '退出登录', 'ac.openSgy': '打开 Schoology ↗', 'ac.disconnect': '删除本站数据',
    'ac.note': '删除当前登录方式在本站保存的数据。若要撤销 Schoology 授权，请另行前往 Schoology 操作。',
    'ac.sgyUser': '通过 Schoology 登录',

    'au.title': '登录', 'au.sub': '在一个地方查看你所有的 Schoology 作业和成绩。',
    'au.sgyTitle': '用 Schoology 登录', 'au.sgyText': '在 Schoology 官方页面用学校账号（Microsoft）登录，无需复制密钥，也不用另设密码。', 'au.sgyBtn': '用 Schoology 登录',
    'au.loginTitle': '已有账号？登录', 'au.username': '用户名', 'au.password': '密码', 'au.showPw': '显示或隐藏密码',
    'au.loginBtn': '进入仪表盘 →', 'au.lockNote': '连续输错 5 次密码将锁定 5 分钟。',
    'au.signingIn': '正在登录…', 'au.ended': '登录已过期，请重新登录。', 'au.disconnected': '已断开连接，你的密钥已从本站删除。',
    'au.regTitle': '首次使用？连接 Schoology',
    'st.1': '获取密钥', 'st.1s': '打开 API 页', 'st.2': '粘贴 Key', 'st.3': '设置账号', 'st.3s': '独立新密码',
    'st.1text': '前往 Schoology 个人 API 页面（如需登录，请使用学校 Microsoft 账号）：', 'st.1btn': '打开 troyschools.schoology.com/api ↗',
    'st.1copy': '从页面上复制这两个值：', 'st.next1': '我已复制，下一步 →',
    'st.keyPh': '粘贴 Consumer Key', 'st.secretPh': '粘贴 Consumer Secret', 'st.back': '← 上一步', 'st.next2': '继续设置密码 →',
    'st.user': '设置用户名', 'st.userPh': '例如 alex.chen', 'st.pw': '设置密码（8 位以上，勿用学校密码）', 'st.pw2': '再次输入密码',
    'st.connect': '完成连接 →', 'st.resetNote': '忘记密码？用同一个密钥和用户名重新连接即可设置新密码。',
    'st.checking': '正在向 Schoology 验证…', 'st.short': '密码至少需要 8 位。', 'st.mismatch': '两次输入的密码不一致。', 'st.needKey': '请先在第 2 步粘贴 Consumer Key 和 Secret。',
    'pw.0': '未输入', 'pw.1': '较弱', 'pw.2': '一般', 'pw.3': '良好', 'pw.4': '很强',

    'd.title': '删除本站数据', 'd.sub': '将永久删除此登录方式的个人工作区、文档链接、已保存的账号与 API 密钥，所有相关设备将退出登录。Schoology 记录和 OneDrive 文件不受影响。', 'd.pw': '请输入本站密码确认删除', 'd.oauth': '输入 DELETE 确认删除', 'd.confirm': '确认断开并删除',

    'err.server': '无法连接服务器，它在运行吗？', 'err.retry': '{msg} 点击刷新重试。',

    'g.title': '连接指南与安全说明', 'g.sub': '如何连接、提交作业以及保护账号',
    'g.body': `
      <h3>最简单：用 Schoology 登录</h3>
      <p>如果看到<b>用 Schoology 登录</b>按钮，点击后在 Schoology/Microsoft 官方页面用学校账号登录，再点 <b>Approve</b> 即可直接回到这里。学校密码不会经过本站。</p>
      <h3>另一种方式：用 API 密钥连接</h3>
      <ol>
        <li>点击<b>打开 troyschools.schoology.com/api</b>，如需登录请用学校 Microsoft 账号。</li>
        <li>复制 <b>Consumer Key</b> 和 <b>Consumer Secret</b>（如果页面有申请或显示密钥的按钮，先点它）。</li>
        <li>在第 2 步粘贴，然后在第 3 步设置用户名和新密码。以后直接用它们登录。</li>
      </ol>
      <h3>作业的文档</h3>
      <p>打开作业，使用<b>文档</b>。<b>粘贴链接</b>可以把任何文档（Word、Notability、Google 文档…）保存到这个作业下。在“账户”页连接 Microsoft 后，<b>新建 Word 文档</b>会在你的 OneDrive 里创建并用 Word 打开，<b>从 OneDrive 选择</b>可以关联已有的文件。移除链接不会删除文件本身。</p>
      <h3>提交作业</h3>
      <p>打开可以提交的作业，使用<b>提交作业</b>：选择文件或输入答案。它会直接进入老师的 Schoology 收件箱，和在 Schoology 上提交一样。不确定的话可以去 Schoology 确认。</p>`,
    'g.safety': `
      <div class="safety-tile"><strong style="color:var(--amber);">🔑 密钥等同于密码</strong>拿到你 Consumer Key 和 Secret 的人可以查看你的课程和成绩，并以你的身份操作 Schoology。切勿截图或发给他人。</div>
      <div class="safety-tile"><strong style="color:var(--sage);">🛡️ 用你的密码加密</strong>密钥保存在单独的加密文件中，用你的用户名 + 密码锁定。本站只保存密码的哈希值。连续错 5 次锁定 5 分钟。</div>
      <div class="safety-tile"><strong style="color:var(--coral);">⚠️ 非官方站点</strong>这是学生自制项目，不是 Troy 学区或 Schoology 官方网站。学校密码只能在 schoology.com 或 microsoftonline.com 页面输入，不要在这里输入。</div>
      <div class="safety-tile"><strong style="color:var(--accent);">🚪 公共设备提醒</strong>在公共电脑上用完请退出登录。可随时选择“删除本站数据”，从本站删除账户、个人工作区和密钥。</div>`,
  },
};
