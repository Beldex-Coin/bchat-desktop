import { MessageRenderingProps } from '../../../../models/messageType';

// the delivery status is shown with the time under the bubble (see MessageContent)
export type MessageStatusSelectorProps = Pick<MessageRenderingProps, 'direction' | 'status'>;
