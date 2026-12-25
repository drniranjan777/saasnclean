const Notification = require('../models/notification.model');

const createNotification = async (userId, { title, body, type }) => {
  const notification = await Notification.create({
    userId,
    title,
    body,
    type,
  });
  return notification;
};

module.exports = { createNotification };
