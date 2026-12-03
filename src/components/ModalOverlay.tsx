import { useEffect, useRef, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  onClose: () => void;
  className?: string;
}

/**
 * 统一的遮罩层：只有「按下」和「松开」都发生在遮罩本身时才关闭。
 *
 * 直接用 onClick={onClose} 有个隐蔽 bug：在弹窗输入框里用鼠标拉选文本，
 * 鼠标松开时落在遮罩上，click 的 target 会变成遮罩，导致弹窗被误关
 * （用户表现为「填写连接时拖选内容窗口就消失」）。
 */
export function ModalOverlay({ children, onClose, className }: Props) {
  const pressedOnOverlay = useRef(false);

  // Escape 统一在遮罩层处理，所有弹窗（连接表单 / 命令面板 / 导出 / 单元格详情）
  // 都获得一致的关闭行为，不必各自重复实现。
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  return (
    <div
      className={`modal-overlay ${className ?? ""}`}
      onMouseDown={(e) => { pressedOnOverlay.current = e.target === e.currentTarget; }}
      onClick={(e) => {
        if (pressedOnOverlay.current && e.target === e.currentTarget) onClose();
        pressedOnOverlay.current = false;
      }}
    >
      {children}
    </div>
  );
}
