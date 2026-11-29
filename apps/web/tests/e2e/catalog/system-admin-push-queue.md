# system-admin-push-queue

push queue 只读 snapshot 和 metrics。成功路径 3 次 GET。没有 pause、resume、clear 或 cancel。

## 暂停和恢复（ADM-26）

操作前读取队列是否已经暂停。原本已暂停时，pause 不发反向 resume。原本在运行时，pause 的补偿才是 resume。resume 只在操作前确实是暂停时才把补偿定为 pause。确认文案写明这是全局动作，服务端不信任确认字段。未知结果不自动再发。
