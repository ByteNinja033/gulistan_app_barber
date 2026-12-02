"""Minimal aiogram 3 bot: /start opens the Mini App.
3-day trial reminders are sent by the Vercel cron (app/api/cron/daily), not by this process.
pip install aiogram
"""
import asyncio, os
from aiogram import Bot, Dispatcher, types
from aiogram.filters import CommandStart
from aiogram.types import WebAppInfo, InlineKeyboardMarkup, InlineKeyboardButton, MenuButtonWebApp

BOT_TOKEN = os.environ["TELEGRAM_BOT_TOKEN"]
WEBAPP_URL = os.environ["APP_URL"]          # must be HTTPS
bot, dp = Bot(BOT_TOKEN), Dispatcher()

@dp.message(CommandStart())
async def start(m: types.Message):
    kb = InlineKeyboardMarkup(inline_keyboard=[[
        InlineKeyboardButton(text="✂️ Gulistan Barbershop", web_app=WebAppInfo(url=WEBAPP_URL))]])
    await m.answer("Xush kelibsiz! / Добро пожаловать!", reply_markup=kb)

async def main():
    await bot.set_chat_menu_button(menu_button=MenuButtonWebApp(text="✂️ Open", web_app=WebAppInfo(url=WEBAPP_URL)))
    await dp.start_polling(bot)

if __name__ == "__main__":
    asyncio.run(main())
