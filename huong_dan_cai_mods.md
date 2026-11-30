# Hướng dẫn cài đặt 6 Mod cho Claude Code

Hướng dẫn dành cho người mới, cài 6 mod trong bản fork `jenazu/claude-code-mods` (replay-theater 0.2.0, helper-desk 0.2.1, chat-handoff 0.3.0, cache-clock 0.3.0, brain-dump 0.2.0, switchboard 0.2.0):

| Mod | Dùng để làm gì | Lệnh chính | Có tốn thêm lượt gọi model không? |
|---|---|---|---|
| **replay-theater** | Xem lại từng thay đổi Claude vừa sửa trong file (dòng xoá màu đỏ, dòng thêm màu xanh, kèm số dòng thật) | `/replay` | Không |
| **helper-desk** | Bảng bên cạnh, mỗi subagent một thẻ: đang làm bước nào, model, token, thời gian | `/helper-desk` | Không (subagent vẫn dùng như bình thường) |
| **chat-handoff** | Viết một "bản bàn giao" để dán sang phiên chat mới mà không mất ngữ cảnh | `/handover` | Có: mỗi lần viết bàn giao tốn 1 request |
| **cache-clock** | Đồng hồ đếm ngược đến khi prompt cache bị nguội; có thể "giữ ấm" cache | `/keep warm`, `/keep off` | Đồng hồ: không. Giữ ấm: có (gửi ping định kỳ) |
| **brain-dump** | Biến một prompt dài, lộn xộn thành prompt rõ ràng 4 phần (việc cần làm, lý do, giới hạn, thế nào là xong) trước khi gửi. Tự chạy với prompt đọc bằng giọng nói, prompt gõ tay thì chỉ chạy khi bạn yêu cầu | `/brain-dump <prompt>` hoặc mở đầu prompt bằng `??` | Có: 2 lượt gọi nhỏ (model `sonnet`) mỗi lần làm gọn prompt |
| **switchboard** | Một danh sách mọi mod đang có: bật/tắt, ẩn panel, cập nhật, cài mod còn thiếu | `/mods` (hoặc `/switchboard`) | Không |

> **Lưu ý:** `chat-handoff` cần `cache-clock` để dùng được tính năng "cache nguội thì gợi ý bàn giao". Nên cài cả hai. Nút `Hide panel` của `switchboard` ẩn được thanh của `cache-clock` và `chat-handoff`, cùng khung của `helper-desk`.

---

## 1. Chuẩn bị

1. **Claude Code** đã cài và đăng nhập, phiên bản có hỗ trợ mod (khoảng `2.1.287` trở lên). Kiểm tra phiên bản:

   ```powershell
   claude --version
   ```

   Cập nhật nếu cần:

   ```powershell
   claude update
   ```

2. **Node.js** có trong PATH (bắt buộc cho `cache-clock`). Kiểm tra:

   ```powershell
   node --version
   ```

   Nếu chưa có, tải bản LTS tại https://nodejs.org rồi mở lại terminal.

3. **Git** (chỉ cần nếu cài theo Cách 2):

   ```powershell
   git --version
   ```

4. **Đọc qua mã nguồn** trong thư mục `plugins/<tên-mod>` trước khi cài. Mod chạy với quyền của tài khoản bạn.

---

## 2. Cách 1: Cài từ marketplace (khuyên dùng)

Mở Claude Code (`claude` trong terminal) và gõ lần lượt trong ô chat:

**Bước 1: Thêm marketplace (chỉ làm một lần):**

```text
/plugin marketplace add jenazu/claude-code-mods
```

**Bước 2: Cài từng mod:**

```text
/plugin install cache-clock@claude-code-mods
/plugin install chat-handoff@claude-code-mods
/plugin install replay-theater@claude-code-mods
/plugin install helper-desk@claude-code-mods
/plugin install brain-dump@claude-code-mods
/plugin install switchboard@claude-code-mods
```

Nếu được hỏi phạm vi (scope), chọn **user** để mod chạy ở mọi dự án.

Hoặc cài ngay từ terminal (ngoài Claude Code). Thêm marketplace trước (chỉ một lần):

```powershell
claude plugin marketplace add jenazu/claude-code-mods
```

Rồi cài mỗi lệnh một mod:

```powershell
claude plugin install cache-clock@claude-code-mods --scope user
```

```powershell
claude plugin install chat-handoff@claude-code-mods --scope user
```

```powershell
claude plugin install replay-theater@claude-code-mods --scope user
```

```powershell
claude plugin install helper-desk@claude-code-mods --scope user
```

```powershell
claude plugin install brain-dump@claude-code-mods --scope user
```

```powershell
claude plugin install switchboard@claude-code-mods --scope user
```

> Cách gộp: `claude plugin install replay-theater --marketplace jenazu/claude-code-mods` sẽ tự thêm marketplace (nếu chưa có) rồi cài mod luôn.

**Bước 3:** Thoát Claude Code rồi **mở một phiên mới** để mod được tải. Gõ `/plugin` để xem danh sách mod đã cài.

---

## 3. Cách 2: Cài từ bản clone về máy (Windows PowerShell)

Dùng cách này khi không truy cập được marketplace, hoặc muốn sửa mod.

**Bước 1: Clone repo:**

```powershell
git clone https://github.com/jenazu/claude-code-mods
```

```powershell
cd claude-code-mods
```

**Bước 2: Cho phép chạy script trong cửa sổ PowerShell hiện tại** (chỉ áp dụng cho cửa sổ này, đóng lại là hết):

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
```

**Bước 3: Cài đúng 6 mod** (quan trọng: nếu chạy không có tham số, script sẽ cài **cả 9 mod**):

```powershell
.\install.ps1 -Mods cache-clock,chat-handoff,replay-theater,helper-desk,brain-dump,switchboard
```

Script sẽ chép mỗi mod vào `%USERPROFILE%\.claude\skills\<tên-mod>` (hoặc vào `$env:CLAUDE_CONFIG_DIR\skills` nếu bạn có đặt biến này). Kết quả mong đợi:

```text
installed cache-clock -> C:\Users\<bạn>\.claude\skills\cache-clock
installed chat-handoff -> ...
installed replay-theater -> ...
installed helper-desk -> ...
installed brain-dump -> ...
installed switchboard -> ...
Start a new Claude Code session to load them.
```

> ⚠️ **Cài lại sẽ xoá và ghi đè** thư mục mod cũ trong `skills`, kể cả những gì bạn tự sửa. Hãy sao lưu trước nếu đã chỉnh mod.

Trên macOS / Linux dùng:

```sh
sh ./install.sh cache-clock chat-handoff replay-theater helper-desk brain-dump switchboard
```

**Bước 4:** Mở **phiên Claude Code mới**.

> Chỉ chọn **một** cách cài cho mỗi mod (marketplace *hoặc* clone), tránh bị tải hai bản.

---

## 4. Kiểm tra sau khi cài và cách dùng

### replay-theater

1. Nhờ Claude sửa một file bất kỳ (ví dụ: "thêm một comment vào đầu file README.md").
2. Gõ `/replay`.
3. Phím tắt trong khung replay:

| Phím | Tác dụng |
|---|---|
| `n` / `Next` | Sang thay đổi tiếp theo |
| `p` / `Prev` | Về thay đổi trước |
| số thứ tự | Nhảy tới bước đó |
| `c` / `Close` / Esc | Đóng khung |

Giới hạn: chỉ ghi lại thay đổi qua công cụ `Edit`/`Write` của Claude (sửa bằng lệnh shell như `sed` thì không), chỉ giữ lượt sửa gần nhất, và **không phải nút hoàn tác**: muốn quay lại thì dùng git.

### helper-desk

- Khung bên cạnh chỉ tự mở khi có subagent đầu tiên chạy (mỗi lượt prompt một lần), nếu cửa sổ terminal đủ rộng (từ 144 cột). Gõ `/helper-desk` để mở ở mọi độ rộng.
- Thử: nhờ Claude "dùng 2 subagent song song để đếm số từ trong README và liệt kê các file". Mỗi subagent sẽ hiện một thẻ chạy rồi chuyển sang hoàn thành.
- Bản này đã bỏ thanh task phía trên ô prompt, vì ứng dụng Claude desktop đã hiện danh sách task.

### cache-clock

- Sau mỗi câu trả lời của Claude, phía trên ô prompt hiện đồng hồ đếm ngược: xanh (cache còn ấm), rồi vàng, rồi đỏ khi sắp nguội.
- Thời gian lấy từ API: tài khoản Claude thường khoảng **1 giờ**, dùng API key khoảng **5 phút**.
- Giữ ấm cache:

| Lệnh | Tác dụng |
|---|---|
| `/keep warm` | Bật giữ ấm, hỏi thời gian (cache 1 giờ: mặc định 2 giờ; cache 5 phút: mặc định 40 phút; tối đa 8 giờ) |
| `/keep warm 25`, `/keep warm 2h` hoặc `/keep warm 1h30` | Bật luôn với thời gian đã chọn |
| `/keep off` | Tắt giữ ấm |
| `/keep-warm` | Bật/tắt nhanh |

Giữ ấm **tốn usage** (mỗi chu kỳ gửi một ping ẩn). Nó tự dừng khi bạn gửi tin nhắn mới, khi hết giờ, hoặc khi bấm `Stop`.

### chat-handoff

- Gõ `/handover` để viết bản bàn giao ngay. Sau đó:
  - `/handover copy`: chép vào clipboard
  - `/handover show`: hiện nội dung
- Mod tự **gợi ý** (hiện nút `Write handoff`, chưa tốn gì cho tới khi bạn bấm) khi:
  - chat đạt khoảng **250.000 token**, hoặc
  - cache đã nguội và chat lớn hơn 50.000 token (cần `cache-clock`).
- Bản bàn giao gồm mục tiêu, quyết định, tiến độ, việc đã thử thất bại, bước tiếp theo, trạng thái git (kể cả các commit tạo ra trong lúc chat, nên thay đổi bạn đã tự commit sẽ không bị ghi là "chưa commit"), danh sách file đã đọc/sửa (gồm cả file bị sửa bằng lệnh shell như `sed -i`, nhờ đối chiếu với git). Nó được lưu tại `%USERPROFILE%\.claude\handoffs\<ngày>-<phiên>.md`.
- **Cách chuyển sang chat mới:** bấm `Copy` (hoặc `/handover copy`), mở một phiên Claude Code mới, dán vào rồi gửi. Bản này không có nút `Start fresh chat` nên không tự đóng chat hiện tại.
- Giá trị bí mật (mật khẩu, token, API key) được thay bằng `<REDACTED>`. Mục **Secrets needed** chỉ ghi *tên* biến cần có. **Vẫn nên đọc lại trước khi gửi cho người khác.**
- Nếu `/handoff` bị plugin khác chiếm thì dùng `/handover`.

### brain-dump

- **Prompt gõ tay:** chỉ chạy khi bạn yêu cầu, dù prompt dài đến đâu. Gõ `/brain-dump <prompt>` hoặc mở đầu prompt bằng `??` (đặt `??` ở giữa prompt thì không có tác dụng).
- **Prompt đọc bằng giọng nói (speech-to-text):** mod tự giữ lại và làm gọn. Muốn gửi nguyên văn thì mở đầu bằng `!!`.
- Mod hỏi 2–3 câu ngắn về chỗ còn thiếu, rồi điền vào ô prompt một prompt 4 phần: việc cần làm, lý do, giới hạn, thế nào là xong. Bạn đọc, sửa, rồi **tự bấm Enter** để gửi.
- Thử: gõ `?? sửa cái lỗi đăng nhập hôm qua với cả làm lại trang cài đặt cho đẹp hơn`.
- Gõ `/brain-dump` hoặc `??` không kèm nội dung để xem cách dùng.
- **Cách nhận biết giọng nói:** Claude Code không cho biết prompt được gõ hay đọc, nên mod đoán dựa trên chữ: từ 40 từ trở lên trên một dòng, không có code, đường dẫn hay danh sách, và có ít nhất hai dấu hiệu sau: từ đệm (`ừm`, `ờ`, `kiểu như`...), từ lặp liền nhau, hoặc từ 35 từ trở lên mà không có dấu chấm. Vì là đoán nên có thể nhầm: prompt gõ tay lộn xộn bị coi là giọng nói (dùng `!!`), hoặc ngược lại (dùng `??`).
- Mỗi lúc chỉ làm gọn một prompt. Yêu cầu thứ hai gửi tới trong lúc đó sẽ bị từ chối.
- **Tốn usage:** mỗi lần làm gọn gồm 2 lượt gọi nhỏ trên model `sonnet`.
- Muốn tắt chế độ tự làm gọn prompt giọng nói: đặt `AUTO_FOR_VOICE = false` ở đầu file `hooks/register.ts` của mod (trong `%USERPROFILE%\.claude\skills\brain-dump`). Lưu ý cài lại sẽ ghi đè chỉnh sửa này.

### switchboard

- Gõ `/mods` để mở danh sách mọi mod đang chạy. Nếu `/mods` bị plugin khác chiếm thì dùng `/switchboard`.
- Mỗi dòng có các nút:

| Nút | Tác dụng |
|---|---|
| `● On` / `○ Off` | Bật/tắt mod. Giống `claude plugin enable/disable`: có hiệu lực ở **mọi** phiên chat, không chỉ phiên hiện tại |
| `Hide panel` / `Show panel` | Mod vẫn bật nhưng ẩn khung hoặc thanh của nó. Panel bị ẩn giữ nguyên trạng thái cho tới khi bạn bấm hiện lại |
| `Update to x.y.z` | Chỉ hiện khi marketplace có bản mới. Sau khi cập nhật cần khởi động lại Claude Code |
| `Check for updates` | Tải lại thông tin các marketplace để tìm bản mới |
| `Install` (mục `Not installed`) | Cài mod mà marketplace có nhưng bạn chưa cài. Mở phiên mới để dùng |
| `Refresh` | Đọc lại danh sách |

- Bản thân switchboard luôn bật (không tự tắt được).
- Tắt một mod trong phiên đang mở có thể vẫn để lại thứ nó đã vẽ (ví dụ thanh phía trên ô prompt) cho tới khi mở phiên mới. Muốn dẹp ngay thì dùng `Hide panel`.
- Mod cài theo Cách 2 hiện tên dạng `<tên-mod>@skills-dir`. Nút `Update` và mục `Not installed` chỉ dùng được với marketplace, nên với mod cài từ bản clone, hãy cập nhật theo mục 5.
- Không gọi model. Chỉ `Check for updates`, `Update` và `Install` mới cần mạng.

---

## 5. Tắt, cập nhật, gỡ cài đặt

**Cài qua marketplace** (thay `replay-theater` bằng tên mod cần thao tác):

```powershell
claude plugin update replay-theater@claude-code-mods --scope user
```

```powershell
claude plugin disable replay-theater@claude-code-mods --scope user
```

```powershell
claude plugin uninstall replay-theater@claude-code-mods --scope user
```

**Cài từ bản clone:**

- *Cập nhật:* trong thư mục repo chạy `git pull --ff-only`, rồi chạy lại lệnh `.\install.ps1 -Mods ...` ở Bước 3 (nhớ sao lưu nếu đã sửa mod).
- *Gỡ:* đóng Claude Code, rồi chuyển **đúng thư mục** của mod đó (ví dụ `%USERPROFILE%\.claude\skills\helper-desk`) ra chỗ khác. Đừng xoá cả thư mục `skills`.
- *Tắt cho riêng một dự án:* thêm vào file `.claude\settings.json` của dự án đó (giữ nguyên các khoá khác):

  ```json
  { "enabledPlugins": { "helper-desk@skills-dir": false } }
  ```

  Nếu cài qua marketplace thì dùng `helper-desk@claude-code-mods`.

Sau mọi thay đổi, **mở phiên mới** để kiểm tra.

---

## 6. Gặp lỗi thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| Gõ `/replay`, `/helper-desk`... báo không có lệnh | Chưa mở phiên mới sau khi cài, hoặc phiên bản Claude Code chưa hỗ trợ mod: chạy `claude update` rồi mở phiên mới |
| `install.ps1 cannot be loaded because running scripts is disabled` | Chạy lệnh `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` trong cùng cửa sổ rồi thử lại |
| `unknown mod: ...` | Gõ sai tên mod, hoặc không đứng trong thư mục `claude-code-mods` khi chạy script |
| Không thấy đồng hồ của cache-clock | Kiểm tra `node --version`; đồng hồ chỉ hiện sau khi Claude trả lời xong ít nhất một lần |
| Khung helper-desk không tự mở | Chưa có subagent nào chạy (khung chỉ tự mở khi có subagent), hoặc cửa sổ quá hẹp (dưới 144 cột): kéo rộng ra hoặc gõ `/helper-desk` |
| Không có gợi ý bàn giao khi cache nguội | Cần cài và bật `cache-clock`, và chat phải lớn hơn 50.000 token |
| Mod hiện hai lần | Đã cài bằng cả hai cách: gỡ một bản |
| brain-dump tự làm gọn một prompt gõ tay | Mod tưởng đó là prompt đọc bằng giọng nói: mở đầu prompt bằng `!!` để gửi nguyên văn |
| brain-dump không làm gọn prompt đọc bằng giọng nói | Prompt ngắn hơn 40 từ hoặc quá "sạch": mở đầu bằng `??` |
| `/mods` mở một thứ khác | Lệnh bị plugin khác chiếm: dùng `/switchboard` |
| Đã tắt mod bằng switchboard nhưng thanh của nó vẫn hiện | Mở phiên mới, hoặc bấm `Hide panel` |

---

*Các mod này còn thử nghiệm, dựa trên API mod giai đoạn early-access, và chưa được kiểm thử trên mọi phiên bản Claude Code. Giấy phép MIT. Tác giả gốc: Cisco Vieira ([FCisco95/claude-code-mods](https://github.com/FCisco95/claude-code-mods)).*
