from flask import Flask
from config import Config

def create_app(config_class=Config):
    app = Flask(__name__)
    app.config.from_object(config_class)

    from application.routes import bp as main_bp  # Mudou de 'app.routes' para 'application.routes'
    app.register_blueprint(main_bp)

    return app
